import type { BluetoothUnavailableReason } from "@waitron/print-agent";
import { addressLabels } from "./address-label.js";

export interface SetupPageWords {
  lang: "en" | "es" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES";
  title: string;
  addressLabel: string;
  addressFixed: string;
  addressPrompt: string;
  invalidAddress: string;
  name: string;
  save: string;
  checking: string;
  waiting: string;
  verification: string;
  matchCode: string;
  pairingClosed: string;
  connected: string;
  following: string;
  lastJob: string;
  noJobs: string;
  lastError: string;
  unauthorized: string;
  box: string;
  cannotReach: (box: string) => string;
  spare: string;
  resetTitle: string;
  resetExplanation: string;
  joinNetwork: string;
  resetPending: string;
  resetting: (remaining: string) => string;
  cancelReset: string;
  bluetoothUnavailable: string;
  bluetoothReason: Record<BluetoothUnavailableReason, string>;
  networkRefused: string;
  requestFailed: string;
  alreadyJoined: string;
  addressReadOnly: string;
  resetUnavailable: string;
  noReset: string;
}

const printCa: SetupPageWords = {
  lang: "ca-ES",
  title: "Agent d’impressió de Waitron",
  addressLabel: addressLabels.ca,
  addressFixed: "La configuració de l’agent fixa l’adreça del servidor i no es pot canviar aquí.",
  addressPrompt:
    "Introdueix l’adreça del servidor del local per connectar aquest agent d’impressió.",
  invalidAddress: "Introdueix l’adreça del servidor, començant per https://",
  name: "Nom",
  save: "Desa",
  checking: "S’està comprovant la connexió amb el local.",
  waiting: "S’està esperant l’aparellament.",
  verification: "S’està esperant l’aparellament. Número:",
  matchCode:
    "Al tauler de control, prem Aparella al costat d’aquest agent i després prem aquest número.",
  pairingClosed: "L’agent d’impressió no s’ha pogut aparellar. Ho continuarà intentant.",
  connected: "Connectat i a punt per imprimir.",
  following: "Servidor connectat",
  lastJob: "Últim treball",
  noJobs: "Encara no s’ha imprès cap treball",
  lastError: "Últim error",
  unauthorized: "Aquest agent d’impressió ja no està aparellat.",
  box: "el servidor",
  cannotReach: (box) => `Ara no es pot connectar amb ${box}. L’agent ho tornarà a intentar.`,
  spare:
    "Aquest és el servidor de reserva del local i no es pot comunicar amb el principal. L’agent tornarà a imprimir quan es recuperi la connexió o quan el servidor de reserva passi a ser el principal.",
  resetTitle: "Connecta amb el servidor d’un altre local",
  resetExplanation:
    "L’agent no es pot connectar al local. Si restableixes la connexió de xarxa, el servidor actual tindrà cinc minuts per recuperar-se abans que l’agent perdi l’autorització.",
  joinNetwork: "Connecta a una altra xarxa",
  resetPending: "Restabliment de la xarxa pendent",
  resetting: (remaining) => `Es restablirà d’aquí a ${remaining}.`,
  cancelReset: "Cancel·la el restabliment",
  bluetoothUnavailable: "No s’han pogut trobar impressores Bluetooth:",
  bluetoothReason: {
    dbus_unreachable: "el bus de missatges del sistema (D-Bus) ha rebutjat l’agent.",
    bluez_not_answering: "el servei Bluetooth de l’ordinador no respon.",
    no_controller: "l’agent no detecta cap adaptador Bluetooth.",
    failed: "ha fallat la consulta al servei Bluetooth de l’ordinador.",
  },
  networkRefused:
    "Aquesta pàgina de configuració no està disponible a la xarxa mentre l’agent d’impressió està connectat.",
  requestFailed: "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  alreadyJoined: "Aquest agent d’impressió ja està vinculat a un servidor.",
  addressReadOnly: "La configuració de l’agent fixa l’adreça del servidor.",
  resetUnavailable: "Ara no es pot restablir la connexió de xarxa.",
  noReset: "No hi ha cap restabliment de xarxa pendent per cancel·lar.",
};

export const setupPageWords: Record<SetupPageWords["lang"], SetupPageWords> = {
  "eu-ES": {
    lang: "eu-ES",
    title: "Waitronen inprimatze-agentea",
    addressLabel: addressLabels.eu,
    addressFixed:
      "Agente honen edukiontzian ezarrita dago Waitron zerbitzariaren helbidea eta ezin da hemen aldatu.",
    addressPrompt:
      "Idatzi lokaleko Waitron zerbitzariaren helbidea inprimatze-agente hau konektatzeko.",
    invalidAddress: "Idatzi Waitron zerbitzariaren helbidea, https:// hasieran jarrita.",
    name: "Izena",
    save: "Gorde",
    checking: "Lokalarekiko konexioa egiaztatzen.",
    waiting: "Parekatzeko zain.",
    verification: "Parekatzeko zain. Zenbakia:",
    matchCode: "Kontrol-panelean, sakatu Parekatu agente honen ondoan eta gero sakatu zenbaki hau.",
    pairingClosed: "Ezin izan da inprimatze-agentea parekatu. Saiatzen jarraituko du.",
    connected: "Konektatuta eta inprimatzeko prest.",
    following: "Konektatutako Waitron zerbitzaria",
    lastJob: "Azken lana",
    noJobs: "Oraindik ez da lanik inprimatu",
    lastError: "Azken errorea",
    unauthorized: "Inprimatze-agente hau jada ez dago parekatuta.",
    box: "Waitron zerbitzaria",
    cannotReach: (box) => `Une honetan ez dago konexiorik (${box}). Agentea berriro saiatuko da.`,
    spare:
      "Hau lokaleko ordezko Waitron zerbitzaria da eta ezin da zerbitzari nagusiarekin komunikatu. Konexioa berreskuratzean edo ordezko zerbitzaria nagusi bihurtzean, agenteak berriro inprimatuko du.",
    resetTitle: "Konektatu beste lokal bateko Waitron zerbitzarira",
    resetExplanation:
      "Agente hau ezin da bere lokalera konektatu. Sareko konexioa berrezartzen baduzu, uneko Waitron zerbitzariak bost minutu izango ditu bere onera itzultzeko agenteak baimena galdu aurretik.",
    joinNetwork: "Konektatu beste sare batera",
    resetPending: "Sarea berrezartzeko zain",
    resetting: (remaining) => `Berrezartzeko falta den denbora: ${remaining}.`,
    cancelReset: "Utzi berrezartzea",
    bluetoothUnavailable: "Ezin dira Bluetooth inprimagailuak aurkitu:",
    bluetoothReason: {
      dbus_unreachable: "sistemaren mezu-busak (D-Bus) agentea baztertu du.",
      bluez_not_answering: "Bluetooth zerbitzuak ez du erantzuten.",
      no_controller: "agenteak ez du Bluetooth egokigailurik hautematen.",
      failed: "ordenagailuko Bluetooth zerbitzuari egindako kontsultak huts egin du.",
    },
    networkRefused:
      "Konfigurazio-orri hau ez dago sarean erabilgarri inprimatze-agentea konektatuta dagoen bitartean.",
    requestFailed: "Eragiketak huts egin du, saiatu berriro.",
    alreadyJoined: "Inprimatze-agente hau Waitron zerbitzari batekin parekatuta dago dagoeneko.",
    addressReadOnly: "Agente honen edukiontzian ezarrita dago Waitron zerbitzariaren helbidea.",
    resetUnavailable: "Ezin da sareko konexioa berrezarri une honetan.",
    noReset: "Ez dago bertan behera uzteko sare-berrezarpenik.",
  },
  "ca-ES": printCa,
  "gl-ES": {
    lang: "gl-ES",
    title: "Axente de impresión de Waitron",
    addressLabel: addressLabels.gl,
    addressFixed:
      "A configuración do axente fixa o enderezo do servidor e non se pode cambiar aquí.",
    addressPrompt:
      "Escribe o enderezo do servidor do local para conectar este axente de impresión.",
    invalidAddress: "Escribe o enderezo do servidor, comezando por https://",
    name: "Nome",
    save: "Garda",
    checking: "Comprobando a conexión co local.",
    waiting: "Agardando polo emparellamento.",
    verification: "Agardando polo emparellamento. Número:",
    matchCode:
      "No panel de control, preme Emparella a carón deste axente e despois preme este número.",
    pairingClosed: "O axente de impresión non se puido emparellar. Seguirá intentándoo.",
    connected: "Conectado e listo para imprimir.",
    following: "Servidor conectado",
    lastJob: "Último traballo",
    noJobs: "Aínda non se imprimiu ningún traballo",
    lastError: "Último erro",
    unauthorized: "Este axente de impresión xa non está emparellado.",
    box: "o servidor",
    cannotReach: (box) =>
      `Non hai conexión ${box === "o servidor" ? "co servidor" : `con ${box}`} neste momento. O axente volverá tentalo.`,
    spare:
      "Este é o servidor de reserva do local e non pode comunicarse co servidor principal. O axente volverá imprimir cando se restableza a conexión ou cando o servidor de reserva pase a ser o principal.",
    resetTitle: "Conecta co servidor doutro local",
    resetExplanation:
      "Este axente non pode conectar co seu local. Se restableces a conexión de rede, o servidor actual terá cinco minutos para recuperarse antes de que o axente perda a autorización.",
    joinNetwork: "Conecta a outra rede",
    resetPending: "Restablecemento da rede pendente",
    resetting: (remaining) => `Restablecerase en ${remaining}.`,
    cancelReset: "Cancela o restablecemento",
    bluetoothUnavailable: "Non se poden atopar impresoras Bluetooth:",
    bluetoothReason: {
      dbus_unreachable: "o bus de mensaxes do sistema (D-Bus) rexeitou o axente.",
      bluez_not_answering: "o servizo Bluetooth non responde.",
      no_controller: "o axente non detecta ningún adaptador Bluetooth.",
      failed: "fallou a consulta ao servizo Bluetooth do ordenador.",
    },
    networkRefused:
      "Esta páxina de configuración non está dispoñible na rede mentres o axente de impresión está conectado.",
    requestFailed: "Non se puido completar a solicitude. Téntao de novo.",
    alreadyJoined: "Este axente de impresión xa está emparellado cun servidor.",
    addressReadOnly: "A configuración do axente fixa o enderezo do servidor.",
    resetUnavailable: "Agora non se pode restablecer a conexión de rede.",
    noReset: "Non hai ningún restablecemento da rede pendente de cancelar.",
  },
  "ca-ES-valencia": {
    ...printCa,
    lang: "ca-ES-valencia",
    addressLabel: addressLabels["ca-ES-valencia"],
    addressFixed: "La configuració de l’agent fixa l’adreça del servidor i no es pot canviar ací.",
    addressPrompt:
      "Introduïx l’adreça del servidor del local per a connectar este agent d’impressió.",
    invalidAddress: "Introduïx l’adreça del servidor, començant per https://",
    save: "Guarda",
    matchCode:
      "Al tauler de control, polsa Aparella al costat d’este agent i després polsa este número.",
    connected: "Connectat i a punt per a imprimir.",
    noJobs: "Encara no s’ha imprés cap treball",
    unauthorized: "Este agent d’impressió ja no està aparellat.",
    spare:
      "Este és el servidor de reserva del local i no es pot comunicar amb el principal. L’agent tornarà a imprimir quan es recupere la connexió o quan el servidor de reserva passe a ser el principal.",
    resetExplanation:
      "L’agent no es pot connectar al local. Si restablixes la connexió de xarxa, el servidor actual tindrà cinc minuts per a recuperar-se abans que l’agent perda l’autorització.",
    resetting: (remaining) => `Es restablirà d’ací a ${remaining}.`,
    bluetoothReason: {
      ...printCa.bluetoothReason,
      bluez_not_answering: "el servici Bluetooth de l’ordinador no respon.",
      failed: "ha fallat la consulta al servici Bluetooth de l’ordinador.",
    },
    networkRefused:
      "Esta pàgina de configuració no està disponible a la xarxa mentre l’agent d’impressió està connectat.",
    alreadyJoined: "Este agent d’impressió ja està vinculat a un servidor.",
    noReset: "No hi ha cap restabliment de xarxa pendent per a cancel·lar.",
  },
  en: {
    lang: "en",
    title: "Waitron print agent",
    addressLabel: addressLabels.en,
    addressFixed: "This agent's box address is set by its container and cannot be changed here.",
    addressPrompt: "Enter the address of the venue's box to connect this print agent.",
    invalidAddress: "Enter the box's address, starting with https://",
    name: "Name",
    save: "Save",
    checking: "Checking the venue connection.",
    waiting: "Waiting to be paired.",
    verification: "Waiting to be paired. Number:",
    matchCode: "In the dashboard, press Pair next to this agent, then tap this number.",
    pairingClosed: "The print agent could not pair. It will keep asking to pair.",
    connected: "Connected and printing.",
    following: "Following",
    lastJob: "Last job",
    noJobs: "no jobs printed yet",
    lastError: "Last error",
    unauthorized: "This print agent is no longer paired.",
    box: "the box",
    cannotReach: (box) => `Can't reach ${box} right now — retrying.`,
    spare:
      "This box is the venue's spare and cannot reach the main box. This agent prints again when it can, or when this box becomes the main box.",
    resetTitle: "Connect to another venue's box",
    resetExplanation:
      "This agent cannot reach its venue. Starting a reset gives the current box five minutes to recover before this agent forgets its approval.",
    joinNetwork: "Join a new network",
    resetPending: "Network reset pending",
    resetting: (remaining) => `Resetting in ${remaining}.`,
    cancelReset: "Cancel reset",
    bluetoothUnavailable: "Bluetooth printers can't be found:",
    bluetoothReason: {
      dbus_unreachable: "the computer's system message bus (D-Bus) refused this agent.",
      bluez_not_answering: "the computer's Bluetooth service is not answering.",
      no_controller: "this agent can see no Bluetooth adapter.",
      failed: "asking the computer's Bluetooth service failed.",
    },
    networkRefused:
      "This setup page is not available on the network while the print agent is connected.",
    requestFailed: "Request unsuccessful, please try again.",
    alreadyJoined: "This print agent has already joined a box.",
    addressReadOnly: "The box address is fixed by this agent's container.",
    resetUnavailable: "A network reset is not available now.",
    noReset: "There is no network reset to cancel.",
  },
  es: {
    lang: "es",
    title: "Agente de impresión de Waitron",
    addressLabel: addressLabels.es,
    addressFixed:
      "La dirección del servidor está configurada en el contenedor de este agente y no se puede cambiar aquí.",
    addressPrompt:
      "Introduce la dirección del servidor del local para conectar este agente de impresión.",
    invalidAddress: "Introduce la dirección del servidor, empezando por https://",
    name: "Nombre",
    save: "Guardar",
    checking: "Comprobando la conexión con el local.",
    waiting: "Esperando el emparejamiento.",
    verification: "Esperando el emparejamiento. Número:",
    matchCode:
      "En el panel de control, pulsa Emparejar junto a este agente y luego pulsa este número.",
    pairingClosed: "El agente de impresión no ha podido emparejarse. Seguirá intentándolo.",
    connected: "Conectado y listo para imprimir.",
    following: "Servidor conectado",
    lastJob: "Último trabajo",
    noJobs: "Aún no se ha impreso ningún trabajo",
    lastError: "Último error",
    unauthorized: "Este agente de impresión ya no está emparejado.",
    box: "el servidor",
    cannotReach: (box) =>
      `No hay conexión con ${box} en este momento. El agente volverá a intentarlo.`,
    spare:
      "Este es el servidor de reserva del local y no puede comunicarse con el servidor principal. El agente volverá a imprimir cuando se restablezca la conexión o cuando el servidor de reserva pase a ser el principal.",
    resetTitle: "Conectar al servidor de otro local",
    resetExplanation:
      "Este agente no puede conectarse a su local. Si restableces la conexión de red, el servidor actual tendrá cinco minutos para recuperarse antes de que el agente pierda su autorización.",
    joinNetwork: "Conectar a otra red",
    resetPending: "Restablecimiento de red pendiente",
    resetting: (remaining) => `Se restablecerá en ${remaining}.`,
    cancelReset: "Cancelar el restablecimiento",
    bluetoothUnavailable: "No se pueden encontrar impresoras Bluetooth:",
    bluetoothReason: {
      dbus_unreachable: "el bus de mensajes del sistema (D-Bus) ha rechazado el agente.",
      bluez_not_answering: "el servicio Bluetooth no responde.",
      no_controller: "el agente no detecta ningún adaptador Bluetooth.",
      failed: "se produjo un error al consultar el servicio Bluetooth del ordenador.",
    },
    networkRefused:
      "Esta página de configuración no está disponible en la red mientras el agente de impresión está conectado.",
    requestFailed: "No se pudo completar la solicitud. Inténtalo de nuevo.",
    alreadyJoined: "Este agente de impresión ya está vinculado a un servidor.",
    addressReadOnly: "La dirección del servidor está fijada en el contenedor de este agente.",
    resetUnavailable: "Ahora no se puede restablecer la conexión de red.",
    noReset: "No hay ningún restablecimiento de red pendiente que cancelar.",
  },
};
