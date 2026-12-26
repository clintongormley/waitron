import { DEVICE_HELP, type DeviceHelp, type DeviceId } from "../trust-page-devices.js";

const connectionCa = {
  title: "Configura la connexió segura",
  intro: "Torna a connectar-te a la xarxa del local i utilitza l’adreça coneguda del servidor.",
  publicOnly:
    "No introdueixis contrasenyes ni claus de recuperació aquí. Torna a obrir HTTPS sense avisos abans de recuperar la configuració.",
  repair: "Configura la connexió segura",
  reconnect: "Torna a connectar",
  needed: "Cal reparar la connexió segura del servidor.",
  spaceLow: "Queda poc espai al disc del servidor.",
  spaceRetry:
    "Quan hi hagi més espai lliure, tria Torna-ho a comprovar i configura la connexió segura.",
  spaceCheckAgain: "Quan hi hagi més espai lliure, tria Torna-ho a comprovar.",
  spaceAction:
    "Waitron no pot alliberar més espai automàticament. La resta del disc conté les dades del local, les còpies de seguretat desades en aquest servidor i fitxers que no són de Waitron. {retry} Si reinstal·les Waitron, el servidor comença de zero i perds tot el que conté, incloses les vendes, tret que després restauris una còpia de seguretat.",
  busy: "S’està configurant la connexió…",
  ready: "Certificat a punt.",
  certificateReady: "Certificat a punt. Segueix les instruccions i torna a connectar-te.",
  open: "Obre Waitron a sota.",
  failed:
    "No s’ha pogut configurar la connexió. Aquesta pàgina no pot resoldre tots els problemes de certificats.",
  operator:
    "Aquest servidor utilitza un certificat instal·lat per separat que aquesta pàgina no pot substituir.",
  serverOnly:
    "Aquesta pàgina no pot reparar la connexió segura d’un servidor de reserva. Apaga’l i torna’l a engegar. En arrencar, renova el certificat si ja no coincideix amb el nom o l’adreça del servidor.",
  javascript:
    "Activa JavaScript al navegador i torna a carregar la pàgina per utilitzar aquestes opcions.",
  check: "Torna-ho a comprovar",
  stop: "Atura",
  stopped: "Intent aturat. Pots tancar aquesta pestanya o tornar a comprovar la connexió.",
  choiceHelp: "Torna-ho a comprovar revisa la connexió sense reparar-la. Atura acaba l’intent.",
  retained: "Conserva el certificat actual d’aquest servidor.",
  retainedHelp:
    "Si aquest dispositiu ja hi confia, continua a sota. Si no, baixa el certificat i instal·la’l al dispositiu.",
  newTrust: "Instal·la el certificat nou de Waitron a cada dispositiu.",
  newTrustHelp: "Segueix les instruccions de cada dispositiu abans de tornar a connectar-te.",
  download: "Baixa el certificat públic",
  downloadHelp:
    "Si el navegador t’ho demana, tria Conserva o Baixa. Si la baixada no comença, elimina el fitxer waitron-ca.crt anterior de les baixades i torna-ho a provar.",
  install: "Ajuda per a la instal·lació",
  managed:
    "Si aquest dispositiu bloqueja la instal·lació del certificat, utilitza’n un del local que la permeti.",
  continue: "Continua a Waitron",
  warning:
    "Comprova la pàgina que s’obre. Continua només si HTTPS no mostra cap avís de certificat.",
  language: "Idioma",
};
export const CONNECTION_TEXT = {
  "eu-ES": {
    title: "Konfiguratu konexio segurua",
    intro:
      "Konektatu berriro lokaleko sarera eta erabili zure Waitron zerbitzariaren helbide ezaguna.",
    publicOnly:
      "Ez sartu hemen pasahitzik edo berreskuratze-gakorik. Konfigurazioa berreskuratu aurretik, ireki orria HTTPS bidez, abisurik gabe.",
    repair: "Konfiguratu konexio segurua",
    reconnect: "Konektatu berriro",
    needed: "Waitron zerbitzariaren konexio segurua konpondu behar da.",
    spaceLow: "Leku gutxi geratzen da Waitron zerbitzariaren diskoan.",
    spaceRetry:
      "Leku gehiago dagoenean, aukeratu «Egiaztatu berriro» eta konfiguratu konexio segurua.",
    spaceCheckAgain: "Leku gehiago dagoenean, aukeratu «Egiaztatu berriro».",
    spaceAction:
      "Waitronek ezin du bere kabuz leku gehiago egin. Diskoaren gainerako zatian lokaleko datuak, Waitron zerbitzari honetan gordetako segurtasun-kopiak eta Waitronenak ez diren fitxategiak daude. {retry} Waitron berriro instalatzen baduzu, zerbitzaria hutsetik hasiko da eta bertan dagoen guztia galduko duzu, salmentak barne, gero segurtasun-kopia bat leheneratu ezean.",
    busy: "Konexioa konfiguratzen…",
    ready: "Ziurtagiria prest dago.",
    certificateReady: "Ziurtagiria prest dago. Jarraitu argibideei eta konektatu berriro.",
    open: "Ireki Waitron behean.",
    failed:
      "Ezin izan da konexioa konfiguratu. Orri honek ezin ditu ziurtagirien arazo guztiak konpondu.",
    operator:
      "Waitron zerbitzari honek aparte instalatutako ziurtagiri bat erabiltzen du eta orri honek ezin du ordeztu.",
    serverOnly:
      "Orri honek ezin du ordezko Waitron zerbitzari baten konexio segurua konpondu. Itzali ordezko zerbitzaria eta piztu berriro. Abiatzean, ziurtagiria berritzen du zerbitzariaren izenarekin edo helbidearekin bat ez badator.",
    javascript:
      "Aukera hauek erabiltzeko, gaitu JavaScript nabigatzailean eta kargatu berriro orri hau.",
    check: "Egiaztatu berriro",
    stop: "Gelditu",
    stopped: "Saiakera gelditu da. Fitxa hau itxi edo konexioa berriro egiazta dezakezu.",
    choiceHelp:
      "«Egiaztatu berriro» aukerak konexioa egiaztatzen du, konpondu gabe. «Gelditu» aukerak saiakera hau amaitzen du.",
    retained: "Gorde Waitron zerbitzari honen uneko ziurtagiria.",
    retainedHelp:
      "Gailu honek ziurtagiria fidagarritzat jotzen badu dagoeneko, jarraitu behean. Bestela, deskargatu eta instalatu gailu honetan.",
    newTrust: "Instalatu Waitronen ziurtagiri berria gailu bakoitzean.",
    newTrustHelp: "Jarraitu gailu bakoitzaren argibideei berriro konektatu aurretik.",
    download: "Deskargatu ziurtagiri publikoa",
    downloadHelp:
      "Nabigatzaileak galdetzen badizu, aukeratu «Gorde» edo «Deskargatu». Deskarga hasten ez bada, ezabatu aurreko waitron-ca.crt fitxategia deskargetatik eta saiatu berriro.",
    install: "Instalatzeko laguntza",
    managed:
      "Gailu honek ziurtagiria instalatzea eragozten badu, erabili instalatzen uzten duen lokaleko gailu bat.",
    continue: "Jarraitu Waitronera",
    warning:
      "Egiaztatu irekitzen den orria. Jarraitu HTTPS konexioak ziurtagiriaren abisurik erakusten ez badu soilik.",
    language: "Hizkuntza",
  },
  "gl-ES": {
    title: "Configura a conexión segura",
    intro: "Volve conectarte á rede do local e usa o enderezo que coñeces do teu servidor.",
    publicOnly:
      "Non introduzas aquí contrasinais nin claves de recuperación. Antes de recuperar a configuración, volve abrir a páxina por HTTPS sen avisos.",
    repair: "Configura a conexión segura",
    reconnect: "Volve conectar",
    needed: "Cómpre reparar a conexión segura do servidor.",
    spaceLow: "Queda pouco espazo no disco do servidor.",
    spaceRetry:
      "Cando haxa máis espazo libre, escolle «Comproba de novo» e configura a conexión segura.",
    spaceCheckAgain: "Cando haxa máis espazo libre, escolle «Comproba de novo».",
    spaceAction:
      "Waitron non pode liberar máis espazo por si só. O resto do disco contén os datos do local, as copias de seguridade gardadas neste servidor e ficheiros alleos a Waitron. {retry} Se reinstalas Waitron, o servidor comeza de cero e perdes todo o que contén, incluídas as vendas, a menos que despois restaures unha copia de seguridade.",
    busy: "Configurando a conexión…",
    ready: "Certificado listo.",
    certificateReady: "Certificado listo. Segue as instrucións e volve conectarte.",
    open: "Abre Waitron máis abaixo.",
    failed:
      "Non se puido configurar a conexión. Esta páxina non pode resolver todos os problemas de certificados.",
    operator:
      "Este servidor usa un certificado instalado por separado que esta páxina non pode substituír.",
    serverOnly:
      "Esta páxina non pode reparar a conexión segura dun servidor de reserva. Apágao e volve acendelo. Ao arrancar, renova o certificado se xa non coincide co nome ou co enderezo do servidor.",
    javascript: "Activa JavaScript no navegador e volve cargar a páxina para usar estas opcións.",
    check: "Comproba de novo",
    stop: "Detén",
    stopped: "Detívose o intento. Podes pechar esta pestana ou comprobar de novo a conexión.",
    choiceHelp: "«Comproba de novo» revisa a conexión sen reparala. «Detén» remata este intento.",
    retained: "Conserva o certificado actual deste servidor.",
    retainedHelp:
      "Se este dispositivo xa confía nel, continúa abaixo. Se non, descárgao e instálao no dispositivo.",
    newTrust: "Instala o novo certificado de Waitron en cada dispositivo.",
    newTrustHelp: "Segue as instrucións de cada dispositivo antes de volver conectarte.",
    download: "Descarga o certificado público",
    downloadHelp:
      "Se o navegador cho pide, escolle «Conservar» ou «Descargar». Se a descarga non comeza, elimina o ficheiro waitron-ca.crt anterior das descargas e téntao de novo.",
    install: "Axuda para a instalación",
    managed:
      "Se este dispositivo bloquea a instalación do certificado, usa un do local que a permita.",
    continue: "Continúa a Waitron",
    warning:
      "Comproba a páxina que se abre. Continúa só se HTTPS non mostra ningún aviso de certificado.",
    language: "Idioma",
  },
  "ca-ES": connectionCa,
  "ca-ES-valencia": {
    ...connectionCa,
    publicOnly:
      "No introduïsques contrasenyes ni claus de recuperació ací. Torna a obrir HTTPS sense avisos abans de recuperar la configuració.",
    spaceRetry:
      "Quan hi haja més espai lliure, tria Torna-ho a comprovar i configura la connexió segura.",
    spaceCheckAgain: "Quan hi haja més espai lliure, tria Torna-ho a comprovar.",
    spaceAction:
      "Waitron no pot alliberar més espai automàticament. La resta del disc conté les dades del local, les còpies de seguretat guardades en este servidor i fitxers que no són de Waitron. {retry} Si reinstal·les Waitron, el servidor comença de zero i perds tot el que conté, incloses les vendes, llevat que després restaures una còpia de seguretat.",
    certificateReady: "Certificat a punt. Seguix les instruccions i torna a connectar-te.",
    open: "Obri Waitron davall.",
    failed:
      "No s’ha pogut configurar la connexió. Esta pàgina no pot resoldre tots els problemes de certificats.",
    operator:
      "Este servidor utilitza un certificat instal·lat per separat que esta pàgina no pot substituir.",
    serverOnly:
      "Esta pàgina no pot reparar la connexió segura d’un servidor de reserva. Apaga’l i torna’l a encendre. En arrancar, renova el certificat si ja no coincidix amb el nom o l’adreça del servidor.",
    javascript:
      "Activa JavaScript al navegador i torna a carregar la pàgina per a utilitzar estes opcions.",
    stop: "Para",
    stopped: "Intent parat. Pots tancar esta pestanya o tornar a comprovar la connexió.",
    choiceHelp: "Torna-ho a comprovar revisa la connexió sense reparar-la. Para acaba l’intent.",
    retained: "Conserva el certificat actual d’este servidor.",
    retainedHelp:
      "Si este dispositiu ja hi confia, continua davall. Si no, baixa el certificat i instal·la’l al dispositiu.",
    newTrustHelp: "Seguix les instruccions de cada dispositiu abans de tornar a connectar-te.",
    managed:
      "Si este dispositiu bloqueja la instal·lació del certificat, utilitza’n un del local que la permeta.",
    warning:
      "Comprova la pàgina que s’obri. Continua només si HTTPS no mostra cap avís de certificat.",
  },
  en: {
    title: "Set up secure connection",
    intro: "Reconnect to the venue network and use your box’s known address.",
    publicOnly:
      "Do not enter passwords or recovery keys here. Reopen HTTPS without warnings before recovering setup.",
    repair: "Set up secure connection",
    reconnect: "Reconnect",
    needed: "The box’s secure connection needs repair.",
    spaceLow: "The box is low on disk space.",
    spaceRetry: "Once more space is free, choose Check again, then set up the secure connection.",
    spaceCheckAgain: "Once more space is free, choose Check again.",
    spaceAction:
      "Waitron cannot free more space by itself: the rest of the disk holds the venue's data, the backups kept on this box and files that are not Waitron's. {retry} If you reinstall Waitron instead, the box starts fresh, but everything on it is lost, sales included, unless a backup is restored afterwards.",
    busy: "Setting up the connection…",
    ready: "Certificate ready.",
    certificateReady: "Certificate ready. Follow the instructions, then reconnect.",
    open: "Open Waitron below.",
    failed: "The connection could not be set up. This page cannot fix every certificate problem.",
    operator: "This box uses a separately installed certificate that this page cannot replace.",
    serverOnly:
      "This page cannot repair a spare box’s secure connection. Switch the spare box off and on: as it starts, it renews a certificate that no longer matches its name or address.",
    javascript: "Enable JavaScript in your browser, then reload this page to use these choices.",
    check: "Check again",
    stop: "Stop",
    stopped: "Stopped. You can close this tab, or check the connection again.",
    choiceHelp: "Check again rereads the connection without repairing it. Stop ends this attempt.",
    retained: "Keep this box’s current certificate.",
    retainedHelp:
      "If this device already trusts it, continue below. Otherwise, download and install it on this device.",
    newTrust: "Install the new Waitron certificate on each device.",
    newTrustHelp: "Follow the instructions for each device before reconnecting.",
    download: "Download public certificate",
    downloadHelp:
      "If your browser asks, choose Keep or Download. If the download does not start, delete the old waitron-ca.crt from your downloads and try again.",
    install: "Installation help",
    managed: "If this device blocks certificate installation, use a venue device that allows it.",
    continue: "Continue to Waitron",
    warning: "Check the page that opens: continue only when HTTPS shows no certificate warning.",
    language: "Language",
  },
  es: {
    title: "Configurar conexión segura",
    intro: "Conéctate a la red del local y usa la dirección conocida de tu servidor.",
    publicOnly:
      "No introduzcas contraseñas ni claves de recuperación aquí. Abre HTTPS sin avisos antes de recuperar la configuración.",
    repair: "Configurar conexión segura",
    reconnect: "Reconectar",
    needed: "La conexión segura del servidor necesita reparación.",
    spaceLow: "Queda poco espacio en el disco del servidor.",
    spaceRetry:
      "Cuando haya más espacio libre, elige Comprobar de nuevo y configura la conexión segura.",
    spaceCheckAgain: "Cuando haya más espacio libre, elige Comprobar de nuevo.",
    spaceAction:
      "Waitron no puede liberar más espacio por sí solo: el resto del disco guarda los datos del local, las copias de seguridad que se guardan en este servidor y archivos que no son de Waitron. {retry} Si en cambio reinstalas Waitron, el servidor empieza de cero, pero se pierde todo lo que contiene, ventas incluidas, salvo que después se restaure una copia de seguridad.",
    busy: "Configurando la conexión…",
    ready: "Certificado listo.",
    certificateReady: "Certificado listo. Sigue las instrucciones y reconecta.",
    open: "Abre Waitron abajo.",
    failed:
      "No se ha podido configurar la conexión. Esta página no puede reparar todos los problemas de certificados.",
    operator:
      "Este servidor usa un certificado instalado por separado que esta página no puede sustituir.",
    serverOnly:
      "Esta página no puede reparar la conexión segura de un servidor de reserva. Apaga y enciende el servidor de reserva: al arrancar, renueva el certificado si ya no coincide con su nombre o su dirección.",
    javascript: "Activa JavaScript en tu navegador y recarga esta página para usar estas opciones.",
    check: "Comprobar de nuevo",
    stop: "Detener",
    stopped: "Intento detenido. Puedes cerrar esta pestaña o comprobar la conexión de nuevo.",
    choiceHelp:
      "Comprobar de nuevo vuelve a leer la conexión sin repararla. Detener finaliza este intento.",
    retained: "Conserva el certificado actual de este servidor.",
    retainedHelp:
      "Si este dispositivo ya confía en él, continúa abajo. Si no, descárgalo e instálalo en este dispositivo.",
    newTrust: "Instala el nuevo certificado de Waitron en cada dispositivo.",
    newTrustHelp: "Sigue las instrucciones de cada dispositivo antes de volver a conectarte.",
    download: "Descargar certificado público",
    downloadHelp:
      "Si tu navegador lo pregunta, elige conservar o descargar el archivo. Si la descarga no empieza, elimina el waitron-ca.crt antiguo de tus descargas y vuelve a intentarlo.",
    install: "Ayuda para instalar",
    managed:
      "Si este dispositivo bloquea la instalación del certificado, usa uno del local que la permita.",
    continue: "Continuar a Waitron",
    warning:
      "Comprueba la página que se abre: continúa solo si HTTPS no muestra avisos del certificado.",
    language: "Idioma",
  },
} as const;

export const CONNECTION_DEVICE_ES: Record<DeviceId, DeviceHelp> = {
  macos: {
    heading: "Instalar en este Mac",
    summary: "macOS: Safari, Chrome, Edge y Firefox",
    removal: [
      "En Acceso a Llaveros, abre el certificado que coincida y comprueba su huella antes de eliminarlo. Revisa los llaveros de inicio de sesión y del sistema.",
    ],
    install: [
      "Abre el archivo descargado con Acceso a Llaveros y añádelo a tu llavero de inicio de sesión.",
      "Abre el certificado, despliega Confianza y elige Confiar siempre en Secure Sockets Layer (SSL). Cierra la ventana y confirma con tu contraseña de Mac si se solicita.",
      "Cierra por completo el navegador y vuelve a abrir esta página.",
    ],
    notes: [
      "En Firefox, permite confiar automáticamente en los certificados raíz de terceros instalados, en Ajustes, Privacidad y seguridad, Certificados.",
    ],
  },
  windows: {
    heading: "Instalar en este PC con Windows",
    summary: "Windows: Edge, Chrome y Firefox",
    removal: [
      "Busca Administrar certificados de usuario en Inicio. En Entidades de certificación raíz de confianza, Certificados, elimina el certificado que coincida.",
      "Para eliminar una copia instalada para todo el equipo, inicia sesión en Windows con una cuenta de administrador.",
    ],
    install: [
      "Abre el archivo descargado y elige Instalar certificado y Usuario actual.",
      "Elige Colocar todos los certificados en el siguiente almacén, Examinar y Entidades de certificación raíz de confianza. Completa la importación y confirma el certificado elegido.",
      "Cierra todas las ventanas del navegador y vuelve a abrir esta página.",
    ],
    notes: [
      "En Firefox, permite certificados raíz de terceros en Privacidad y seguridad, o importa el archivo con su administrador de certificados.",
    ],
  },
  linux: {
    heading: "Instalar en este PC con Linux",
    summary: "Linux: Chrome, Chromium y Edge",
    removal: [
      "Elimina el certificado que coincida de Certificados personalizados o Autoridades en cada navegador donde la instalaste.",
    ],
    install: [
      "Busca Administrar certificados en la configuración de Chrome o Chromium, o abre <code>chrome://certificate-manager</code>.",
      "En Certificados personalizados, Certificados de confianza, importa el archivo. Si aparece Autoridades, permite identificar sitios web.",
      "En Edge, busca Administrar certificados o abre <code>edge://certificate-manager</code> e importa el archivo como autoridad de confianza.",
      "Cierra por completo el navegador y vuelve a abrir esta página.",
    ],
    notes: [
      "Instala el archivo en cada navegador que uses. Firefox en Linux tiene su propia lista; sigue sus instrucciones.",
      "Si este dispositivo bloquea la instalación del certificado, usa uno del local que la permita.",
    ],
  },
  chromeos: {
    heading: "Instalar en este Chromebook",
    summary: "ChromeOS: Chrome",
    removal: [
      "Elimina el certificado que coincida en el mismo administrador de certificados donde la importaste.",
    ],
    install: [
      "Busca Administrar certificados en la configuración de Chrome, o abre <code>chrome://certificate-manager</code>.",
      "Importa el archivo en Certificados personalizados, Certificados de confianza. Si aparece Autoridades, permite identificar sitios web.",
      "Cierra por completo Chrome y vuelve a abrir esta página.",
    ],
    notes: [
      "Si este dispositivo bloquea la instalación del certificado, usa uno del local que la permita.",
    ],
  },
  android: {
    heading: "Instalar en este teléfono o tableta Android",
    summary: "Android: Chrome, Edge, Firefox y Samsung Internet",
    removal: [
      "En un Pixel, abre Cifrado y credenciales, Credenciales de confianza, Usuario. En otros teléfonos, como algunos OPPO, abre el almacenamiento de credenciales, los certificados de confianza y, después, Usuario. Abre el certificado que coincida y comprueba su huella antes de eliminarlo.",
    ],
    install: [
      "No abras el archivo descargado. Busca «certificado» en Ajustes de Android y elige la opción de instalar un certificado o de instalar certificados desde el almacenamiento. En un Pixel, busca Seguridad y privacidad, Más seguridad y privacidad, Cifrado y credenciales.",
      "Elige Certificado de CA y, cuando Android avise de que tus datos no serán privados, elige instalarlo de todos modos. Confirma tu identidad si se solicita y selecciona el archivo descargado.",
      "Cierra el navegador desde las aplicaciones recientes y vuelve a abrir esta página.",
    ],
    notes: [
      "La autoridad se instala para todo el dispositivo. Puedes usar un dispositivo del local en lugar de tu teléfono personal.",
    ],
  },
  ios: {
    heading: "Instalar en este iPhone o iPad",
    summary: "iPhone y iPad: Safari, Chrome, Edge y Firefox",
    removal: [
      "Abre Ajustes, General, VPN y gestión de dispositivos. Abre el perfil y comprueba su certificado. Si coincide, elige Eliminar perfil.",
    ],
    install: [
      "Abre esta página en Safari para descargar el archivo y permite la descarga del perfil.",
      "Abre Ajustes, General, VPN y gestión de dispositivos. Selecciona el perfil descargado e instálalo.",
      "En Ajustes, General, Información, Ajustes de confianza de certificados, activa la confianza total para este certificado. Instalar el perfil no basta.",
      "Cierra el navegador desde las aplicaciones recientes y vuelve a abrir esta página.",
    ],
  },
  "firefox-linux": {
    heading: "Instalar en Firefox para Linux",
    summary: "Firefox en Linux: su propio administrador de certificados",
    removal: [
      "En la misma lista de Autoridades, selecciona el certificado que coincida y elige Eliminar o dejar de confiar.",
    ],
    install: [
      "Abre Ajustes, Privacidad y seguridad, Certificados, Ver certificados.",
      "Elige Autoridades, Importar, selecciona el archivo descargado y permite identificar sitios web.",
      "Cierra por completo Firefox y vuelve a abrir esta página.",
    ],
    notes: [
      "Firefox en Linux necesita esta importación aunque ya hayas instalado el archivo para Chrome.",
    ],
  },
};

function deviceHelpCa(valencia: boolean): Record<DeviceId, DeviceHelp> {
  const open = valencia ? "Obri" : "Obre";
  const page = valencia ? "esta pàgina" : "aquesta pàgina";
  const close = `Tanca del tot el navegador i torna a obrir ${page}.`;
  const swipe = `Tanca el navegador des de les aplicacions recents i torna a obrir ${page}.`;
  const blocked = valencia
    ? "Si no pots importar o eliminar el certificat, utilitza un dispositiu del local que ho permeta."
    : "Si no pots importar o eliminar el certificat, utilitza un dispositiu del local que ho permeti.";
  const thisDevice = valencia ? "este" : "aquest";
  const matching = valencia ? "que coincidisca" : "que coincideixi";
  return {
    macos: {
      heading: `Instal·la el certificat en ${thisDevice} Mac`,
      summary: "macOS — Safari, Chrome, Edge i Firefox",
      install: [
        `${open} el fitxer baixat amb Accés a Clauers i ${valencia ? "afig-lo" : "afegeix-lo"} al clauer d’inici de sessió.`,
        `${open} el certificat, desplega Confiança i tria Confia sempre per a Secure Sockets Layer (SSL). Tanca la finestra i confirma amb la contrasenya del Mac si te la demana.`,
        close,
      ],
      removal: [
        `${open} el certificat ${matching} a Accés a Clauers i comprova’n l’empremta abans d’eliminar-lo. Revisa tant el clauer d’inici de sessió com el del sistema.`,
      ],
      notes: [
        "Al Firefox, a Paràmetres, Privadesa i seguretat, Certificats, permet confiar automàticament en els certificats arrel de tercers instal·lats.",
      ],
    },
    windows: {
      heading: `Instal·la el certificat en ${thisDevice} ordinador amb Windows`,
      summary: "Windows — Edge, Chrome i Firefox",
      install: [
        `${open} el fitxer baixat i tria Instal·la el certificat i Usuari actual.`,
        "Tria Col·loca tots els certificats al magatzem següent, Navega i Entitats de certificació arrel de confiança. Acaba la importació i confirma el certificat triat.",
        `Tanca totes les finestres del navegador i torna a obrir ${page}.`,
      ],
      removal: [
        `Busca Administra els certificats d’usuari al menú Inici. A Entitats de certificació arrel de confiança, Certificats, elimina el certificat ${matching}.`,
        "Si la còpia està instal·lada a tot l’ordinador, inicia sessió al Windows amb un compte d’administrador i elimina-la.",
      ],
      notes: [
        "Al Firefox, permet els certificats arrel de tercers a Privadesa i seguretat o importa el fitxer amb el gestor de certificats del Firefox.",
      ],
    },
    linux: {
      heading: `Instal·la el certificat en ${thisDevice} ordinador amb Linux`,
      summary: "Linux — Chrome, Chromium i Edge",
      install: [
        `${open} la configuració del Chrome o del Chromium i busca Gestiona els certificats, o escriu <code>chrome://certificate-manager</code> a la barra d’adreces.`,
        "A Certificats personalitzats, Certificats de confiança, importa el fitxer. Si hi ha l’opció Autoritats, permet la identificació de llocs web.",
        "A l’Edge, busca Gestiona els certificats o escriu <code>edge://certificate-manager</code> i importa el fitxer com a autoritat de confiança.",
        close,
      ],
      removal: [
        `Elimina el certificat ${matching} de Certificats personalitzats o Autoritats a cada navegador on el vas instal·lar.`,
      ],
      notes: [
        "Instal·la el fitxer a cada navegador que utilitzes. El Firefox per a Linux té una llista pròpia. Consulta’n les instruccions.",
        blocked,
      ],
    },
    chromeos: {
      heading: `Instal·la el certificat en ${thisDevice} Chromebook`,
      summary: "ChromeOS — Chrome",
      install: [
        `${open} la configuració del Chrome i busca Gestiona els certificats o escriu <code>chrome://certificate-manager</code> a la barra d’adreces.`,
        "Importa el fitxer a Certificats personalitzats, Certificats de confiança. Si hi ha l’opció Autoritats, permet la identificació de llocs web.",
        `Tanca del tot el Chrome i torna a obrir ${page}.`,
      ],
      removal: [
        `Elimina el certificat ${matching} al mateix gestor de certificats on el vas importar.`,
      ],
      notes: [blocked],
    },
    android: {
      heading: `Instal·la el certificat en ${thisDevice} telèfon o tauleta Android`,
      summary: "Android — Chrome, Edge, Firefox i Samsung Internet",
      install: [
        `Deixa el fitxer baixat sense obrir. ${open} els ajustos d’Android, busca «certificat» i tria Instal·la un certificat o Instal·la certificats des de l’emmagatzematge. En un Pixel, busca Seguretat i privadesa, Més opcions de seguretat i privadesa, Xifratge i credencials.`,
        "Tria Certificat de CA. Davant l’avís d’Android que les dades no seran privades, tria Instal·la igualment. Confirma la identitat si cal i selecciona el fitxer baixat.",
        swipe,
      ],
      removal: [
        `En un Pixel, ves a Xifratge i credencials, Credencials de confiança, Usuari. En altres telèfons, com alguns OPPO, ves a Emmagatzematge de credencials, Certificats de confiança, Usuari. ${open} el certificat ${matching} i comprova’n l’empremta abans d’eliminar-lo.`,
      ],
      notes: [
        "Tot el dispositiu confiarà en l’autoritat de certificació. Pots utilitzar un dispositiu del local en lloc del telèfon personal.",
      ],
    },
    ios: {
      heading: `Instal·la el certificat en ${thisDevice} iPhone o iPad`,
      summary: "iPhone i iPad (iOS i iPadOS) — Safari, Chrome, Edge i Firefox",
      install: [
        `${open} ${page} al Safari, baixa el fitxer i permet la baixada del perfil.`,
        `${open} Configuració, General, VPN i gestió de dispositius. Selecciona el perfil baixat i instal·la’l.`,
        `${open} Configuració, General, Informació, Configuració de confiança dels certificats i activa la confiança total en el certificat. No n’hi ha prou amb instal·lar el perfil.`,
        swipe,
      ],
      removal: [
        `${open} Configuració, General, VPN i gestió de dispositius. ${open} el perfil i comprova el certificat. Si és el mateix, tria Elimina el perfil.`,
      ],
    },
    "firefox-linux": {
      heading: "Instal·la el certificat al Firefox per a Linux",
      summary: "Firefox per a Linux — gestor de certificats propi",
      install: [
        `${open} Paràmetres, Privadesa i seguretat, Certificats, Mostra els certificats.`,
        "Tria Autoritats, Importa, selecciona el fitxer baixat i permet la identificació de llocs web.",
        `Tanca del tot el Firefox i torna a obrir ${page}.`,
      ],
      removal: [
        `A la mateixa llista d’Autoritats, selecciona el certificat ${matching} i tria Elimina o deixa de confiar-hi.`,
      ],
      notes: [
        "El Firefox per a Linux no consulta la llista de certificats del sistema. Cal fer la importació fins i tot si ja has instal·lat el fitxer al Chrome.",
      ],
    },
  };
}
const closeGl = "Pecha o navegador por completo e volve abrir esta páxina.";
const swipeGl = "Pecha o navegador desde as aplicacións recentes e volve abrir esta páxina.";
const blockedGl =
  "Se non podes importar ou eliminar o certificado, usa un dispositivo do local que o permita.";
const chromeGl =
  "Na configuración de Chrome, busca «Xestionar certificados» ou abre <code>chrome://certificate-manager</code>.";
const importGl =
  "Na sección de certificados personalizados, abre «Certificados de confianza» e importa o ficheiro. Se aparece «Autoridades», permite que o certificado identifique sitios web.";
const devicesGl: Record<DeviceId, DeviceHelp> = {
  macos: {
    heading: "Instala o certificado neste Mac",
    summary: "macOS — Safari, Chrome, Edge e Firefox",
    removal: [
      "En «Acceso a Llaveros», abre o certificado que coincida e comproba a pegada dixital antes de eliminalo. Revisa os chaveiros de inicio de sesión e do sistema.",
    ],
    install: [
      "Abre o ficheiro descargado con «Acceso a Llaveros» e engádeo ao chaveiro de inicio de sesión.",
      "Abre o certificado, desprega «Confiar» e escolle «Confiar siempre» para «Secure Sockets Layer (SSL)». Pecha a xanela e confirma co contrasinal do Mac se cho pide.",
      closeGl,
    ],
    notes: [
      "En Firefox, abre «Configuración», «Privacidade e seguranza», «Certificados» e permite que Firefox confíe automaticamente nos certificados raíz de terceiros que instales.",
    ],
  },
  windows: {
    heading: "Instala o certificado neste PC con Windows",
    summary: "Windows — Edge, Chrome e Firefox",
    removal: [
      "En Inicio, busca «certmgr.msc» para xestionar os certificados de usuario. Abre «Entidades de certificación raíz de confianza», «Certificados» e elimina o certificado que coincida.",
      "Para eliminar unha copia instalada para todo o PC, inicia sesión en Windows cunha conta de administrador.",
    ],
    install: [
      "Abre o ficheiro descargado e escolle «Instalar certificado» e «Usuario actual».",
      "Escolle «Colocar todos los certificados en el siguiente almacén», «Examinar» e «Entidades de certificación raíz de confianza». Remata a importación e confirma o certificado que escolliches.",
      "Pecha todas as xanelas do navegador e volve abrir esta páxina.",
    ],
    notes: [
      "En Firefox, permite os certificados raíz de terceiros en «Privacidade e seguranza» ou importa o ficheiro co xestor de certificados de Firefox.",
    ],
  },
  linux: {
    heading: "Instala o certificado neste PC con Linux",
    summary: "Linux — Chrome, Chromium e Edge",
    removal: [
      "En cada navegador no que o instalaches, elimina o certificado que coincida da sección de certificados personalizados ou de «Autoridades».",
    ],
    install: [
      "Na configuración de Chrome ou Chromium, busca «Xestionar certificados» ou abre <code>chrome://certificate-manager</code>.",
      importGl,
      "En Edge, busca «Administrar certificados» na configuración ou abre <code>edge://certificate-manager</code> e importa o ficheiro como autoridade de confianza.",
      closeGl,
    ],
    notes: [
      "Instala o ficheiro en cada navegador que uses. Firefox en Linux ten a súa propia lista. Segue as instrucións de Firefox.",
      blockedGl,
    ],
  },
  chromeos: {
    heading: "Instala o certificado neste Chromebook",
    summary: "ChromeOS — Chrome",
    removal: [
      "Elimina o certificado que coincida no mesmo xestor de certificados no que o importaches.",
    ],
    install: [chromeGl, importGl, "Pecha Chrome por completo e volve abrir esta páxina."],
    notes: [blockedGl],
  },
  android: {
    heading: "Instala o certificado neste teléfono ou tableta Android",
    summary: "Android — Chrome, Edge, Firefox e Samsung Internet",
    removal: [
      "Nun Pixel, abre «Encriptación e credenciais», «Credenciais de confianza», «Usuario». Noutros teléfonos, como algúns OPPO, abre o almacenamento de credenciais, os certificados de confianza e despois «Usuario». Abre o certificado que coincida e comproba a pegada dixital antes de eliminalo.",
    ],
    install: [
      "Non abras o ficheiro descargado. Busca «certificado» en «Configuración» de Android e escolle «Instalar un certificado» ou a opción de instalar desde o almacenamento. Nun Pixel, abre «Seguranza e privacidade», «Máis seguranza e privacidade», «Encriptación e credenciais».",
      "Escolle «Certificado de CA». Cando Android avise de que os teus datos non serán privados, escolle «Instalar igualmente». Confirma a túa identidade se cho pide e selecciona o ficheiro descargado.",
      swipeGl,
    ],
    notes: [
      "A autoridade instálase en todo o dispositivo. Podes usar un dispositivo do local en vez do teu teléfono persoal.",
    ],
  },
  ios: {
    heading: "Instala o certificado neste iPhone ou iPad",
    summary: "iPhone e iPad (iOS e iPadOS) — Safari, Chrome, Edge e Firefox",
    removal: [
      "Abre «Ajustes», «General», «VPN y gestión de dispositivos». Abre o perfil e comproba o certificado. Se coincide, escolle «Eliminar perfil».",
    ],
    install: [
      "Abre esta páxina en Safari para descargar o ficheiro e permite a descarga do perfil.",
      "Abre «Ajustes», «General», «VPN y gestión de dispositivos». Selecciona o perfil descargado e instálao.",
      "En «Ajustes», «General», «Información», «Ajustes de confianza de los certificados», activa a confianza total neste certificado. Non abonda con instalar o perfil.",
      swipeGl,
    ],
  },
  "firefox-linux": {
    heading: "Instala o certificado en Firefox para Linux",
    summary: "Firefox en Linux — o seu propio xestor de certificados",
    removal: [
      "Na mesma lista de «Entidades», selecciona o certificado que coincida e escolle «Eliminar ou deixar de confiar…».",
    ],
    install: [
      "Abre «Configuración», «Privacidade e seguranza», «Certificados» e escolle a opción para ver os certificados.",
      "Escolle «Entidades», «Importar…», selecciona o ficheiro descargado e permite que o certificado identifique sitios web.",
      "Pecha Firefox por completo e volve abrir esta páxina.",
    ],
    notes: [
      "Firefox en Linux precisa esta importación aínda que xa instalases o ficheiro para Chrome.",
    ],
  },
};

const closeEu = "Itxi nabigatzailea erabat eta ireki berriro orri hau.";
const swipeEu = "Itxi nabigatzailea azken aplikazioen zerrendatik eta ireki berriro orri hau.";
const blockedEu =
  "Ezin baduzu ziurtagiria inportatu edo ezabatu, erabili hori egiten uzten duen lokaleko gailu bat.";
const importEu =
  "Ziurtagiri pertsonalizatuen atalean, ireki «Ziurtagiri fidagarriak» eta inportatu fitxategia. «Autoritateak» agertzen bada, eman ziurtagiriari webguneak identifikatzeko baimena.";
const devicesEu: Record<DeviceId, DeviceHelp> = {
  macos: {
    heading: "Instalatu ziurtagiria Mac honetan",
    summary: "macOS — Safari, Chrome, Edge eta Firefox",
    removal: [
      "«Acceso a Llaveros» aplikazioan, ireki bat datorren ziurtagiria eta egiaztatu hatz-marka ezabatu aurretik. Begiratu saioa hasteko eta sistemako giltza-sortetan.",
    ],
    install: [
      "Ireki deskargatutako fitxategia «Acceso a Llaveros» aplikazioarekin eta gehitu saioa hasteko giltza-sortari.",
      "Ireki ziurtagiria, zabaldu «Confiar» eta hautatu «Confiar siempre» «Secure Sockets Layer (SSL)» aukeran. Itxi leihoa eta, eskatzen badizu, berretsi Macaren pasahitzarekin.",
      closeEu,
    ],
    notes: [
      "Firefoxen, ireki «Ezarpenak», «Pribatutasuna eta segurtasuna», «Ziurtagiriak» eta utzi Firefoxi zuk instalatutako hirugarrenen erro-ziurtagiriak automatikoki fidagarritzat jotzen.",
    ],
  },
  windows: {
    heading: "Instalatu ziurtagiria Windows duen ordenagailu honetan",
    summary: "Windows — Edge, Chrome eta Firefox",
    removal: [
      "Bilatu «certmgr.msc» Hasi menuan erabiltzailearen ziurtagiriak kudeatzeko. Ireki «Entidades de certificación raíz de confianza», «Certificados» eta ezabatu bat datorren ziurtagiria.",
      "Ordenagailu osorako instalatutako kopia bat ezabatzeko, hasi saioa Windowsen administratzaile-kontu batekin.",
    ],
    install: [
      "Ireki deskargatutako fitxategia eta aukeratu «Instalar certificado» eta «Usuario actual».",
      "Aukeratu «Colocar todos los certificados en el siguiente almacén», «Examinar» eta «Entidades de certificación raíz de confianza». Amaitu inportazioa eta berretsi aukeratutako ziurtagiria.",
      "Itxi nabigatzailearen leiho guztiak eta ireki berriro orri hau.",
    ],
    notes: [
      "Firefoxen, baimendu hirugarrenen erro-ziurtagiriak «Pribatutasuna eta segurtasuna» atalean edo inportatu fitxategia Firefoxen ziurtagiri-kudeatzailearekin.",
    ],
  },
  linux: {
    heading: "Instalatu ziurtagiria Linux duen ordenagailu honetan",
    summary: "Linux — Chrome, Chromium eta Edge",
    removal: [
      "Ziurtagiria instalatu duzun nabigatzaile bakoitzean, ezabatu bat datorren ziurtagiria ziurtagiri pertsonalizatuen ataletik edo «Autoritateak» ataletik.",
    ],
    install: [
      "Chrome edo Chromium nabigatzailearen ezarpenetan, bilatu «Kudeatu ziurtagiriak» edo ireki <code>chrome://certificate-manager</code>.",
      importEu,
      "Edgen, bilatu «Administrar certificados» ezarpenetan edo ireki <code>edge://certificate-manager</code> eta inportatu fitxategia autoritate fidagarri gisa.",
      closeEu,
    ],
    notes: [
      "Instalatu fitxategia erabiltzen duzun nabigatzaile bakoitzean. Linuxen, Firefoxek bere zerrenda du. Jarraitu Firefoxen argibideei.",
      blockedEu,
    ],
  },
  chromeos: {
    heading: "Instalatu ziurtagiria Chromebook honetan",
    summary: "ChromeOS — Chrome",
    removal: [
      "Ezabatu bat datorren ziurtagiria inportatzeko erabili zenuen ziurtagiri-kudeatzaile berean.",
    ],
    install: [
      "Chromeren ezarpenetan, bilatu «Kudeatu ziurtagiriak» edo ireki <code>chrome://certificate-manager</code>.",
      importEu,
      "Itxi Chrome erabat eta ireki berriro orri hau.",
    ],
    notes: [blockedEu],
  },
  android: {
    heading: "Instalatu ziurtagiria Android telefono edo tableta honetan",
    summary: "Android — Chrome, Edge, Firefox eta Samsung Internet",
    removal: [
      "Pixel batean, ireki «Enkriptatzea eta kredentzialak», «Kredentzial fidagarriak», «Erabiltzailea». Beste telefono batzuetan, adibidez OPPO batzuetan, ireki kredentzialen biltegia, ziurtagiri fidagarriak eta gero «Erabiltzailea». Ireki bat datorren ziurtagiria eta egiaztatu hatz-marka ezabatu aurretik.",
    ],
    install: [
      "Ez ireki deskargatutako fitxategia. Bilatu «ziurtagiria» Androiden ezarpenetan eta aukeratu «Instalatu ziurtagiri bat» edo biltegitik instalatzeko aukera. Pixel batean, ireki «Segurtasuna eta pribatutasuna», «Segurtasun eta pribatutasun gehiago», «Enkriptatzea eta kredentzialak».",
      "Aukeratu «CA ziurtagiria». Androidek zure datuak pribatuak izango ez direla ohartarazten duenean, aukeratu «Instalatu hala ere». Eskatzen badizu, berretsi zure identitatea eta hautatu deskargatutako fitxategia.",
      swipeEu,
    ],
    notes: [
      "Autoritatea gailu osorako instalatzen da. Zure telefono pertsonalaren ordez lokaleko gailu bat erabil dezakezu.",
    ],
  },
  ios: {
    heading: "Instalatu ziurtagiria iPhone edo iPad honetan",
    summary: "iPhone eta iPad (iOS eta iPadOS) — Safari, Chrome, Edge eta Firefox",
    removal: [
      "Ireki «Ajustes», «General», «VPN y gestión de dispositivos». Ireki profila eta egiaztatu ziurtagiria. Bat badator, aukeratu «Eliminar perfil».",
    ],
    install: [
      "Ireki orri hau Safarin fitxategia deskargatzeko eta baimendu profila deskargatzea.",
      "Ireki «Ajustes», «General», «VPN y gestión de dispositivos». Hautatu deskargatutako profila eta instalatu.",
      "«Ajustes», «General», «Información», «Ajustes de confianza de los certificados» atalean, aktibatu ziurtagiri honenganako erabateko konfiantza. Ez da nahikoa profila instalatzea.",
      swipeEu,
    ],
  },
  "firefox-linux": {
    heading: "Instalatu ziurtagiria Linuxerako Firefoxen",
    summary: "Firefox Linuxen — bere ziurtagiri-kudeatzailea",
    removal: [
      "«Autoritateak» zerrenda berean, hautatu bat datorren ziurtagiria eta aukeratu «Ezabatu edo ez fidatu…».",
    ],
    install: [
      "Ireki «Ezarpenak», «Pribatutasuna eta segurtasuna», «Ziurtagiriak» eta aukeratu ziurtagiriak ikusteko aukera.",
      "Aukeratu «Autoritateak», «Inportatu…», hautatu deskargatutako fitxategia eta eman ziurtagiriari webguneak identifikatzeko baimena.",
      "Itxi Firefox erabat eta ireki berriro orri hau.",
    ],
    notes: [
      "Linuxen, Firefoxek inportazio hau behar du fitxategia Chromerako instalatu baduzu ere.",
    ],
  },
};

export const CONNECTION_DEVICES = {
  "eu-ES": devicesEu,
  "gl-ES": devicesGl,
  en: DEVICE_HELP,
  es: CONNECTION_DEVICE_ES,
  "ca-ES": deviceHelpCa(false),
  "ca-ES-valencia": deviceHelpCa(true),
};
