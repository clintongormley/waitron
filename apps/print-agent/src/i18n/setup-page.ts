import type { BluetoothUnavailableReason } from "@waitron/print-agent";
import { addressLabels } from "./address-label.js";

export interface SetupPageWords {
  lang: "en" | "es";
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
  alreadyJoined: string;
  addressReadOnly: string;
  setupChanged: string;
  resetUnavailable: string;
  noReset: string;
}

export const setupPageWords: Record<SetupPageWords["lang"], SetupPageWords> = {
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
    waiting: "Waiting for approval.",
    verification: "Waiting for approval — verification code",
    matchCode: "Match this number in the dashboard to accept the agent.",
    pairingClosed:
      "Ask the manager to open Add an agent on the Printers page of the dashboard, then wait — this agent keeps asking.",
    connected: "Connected and printing.",
    following: "Following",
    lastJob: "Last job",
    noJobs: "no jobs printed yet",
    lastError: "Last error",
    unauthorized:
      "This agent no longer has approval. Save the box address below and approve the new join in the dashboard.",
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
      dbus_unreachable:
        "the computer's system message bus (D-Bus) refused this agent. Check that the agent runs under its own AppArmor profile, waitron-print-agent: sudo bash waitron.sh install loads it and names it in .env as WAITRON_PRINT_AGENT_APPARMOR.",
      bluez_not_answering:
        "the computer's Bluetooth service is not answering. Check that the Bluetooth service (bluetoothd) is running on this computer.",
      no_controller: "this agent can see no Bluetooth adapter. Check that this computer has one.",
      failed: "asking the computer's Bluetooth service failed. The agent's log has the details.",
    },
    networkRefused:
      "This setup page is not available on the network while the print agent is connected.",
    alreadyJoined: "The print agent is already joined.",
    addressReadOnly: "The box address is fixed by this agent's container.",
    setupChanged: "The print agent setup state changed. Try again.",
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
    waiting: "Esperando aprobación.",
    verification: "Esperando aprobación. Código de verificación:",
    matchCode: "Comprueba que este código coincide con el del panel de control y acepta el agente.",
    pairingClosed:
      "Pide a un responsable que abra «Añadir un agente» en la página Impresoras del panel de control. El agente seguirá intentando conectarse.",
    connected: "Conectado y listo para imprimir.",
    following: "Servidor conectado",
    lastJob: "Último trabajo",
    noJobs: "Aún no se ha impreso ningún trabajo",
    lastError: "Último error",
    unauthorized:
      "Este agente ya no está autorizado. Guarda la dirección del servidor y aprueba la nueva conexión en el panel de control.",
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
      dbus_unreachable:
        "el bus de mensajes del sistema (D-Bus) ha rechazado el agente. Comprueba que se ejecuta con el perfil de AppArmor waitron-print-agent. El comando sudo bash waitron.sh install carga el perfil y lo indica en la variable WAITRON_PRINT_AGENT_APPARMOR del archivo .env.",
      bluez_not_answering:
        "el servicio Bluetooth no responde. Comprueba que el servicio Bluetooth (bluetoothd) está en ejecución en este ordenador.",
      no_controller:
        "el agente no detecta ningún adaptador Bluetooth. Comprueba que este ordenador tiene uno.",
      failed:
        "se produjo un error al consultar el servicio Bluetooth del ordenador. Consulta el registro del agente para ver los detalles.",
    },
    networkRefused:
      "Esta página de configuración no está disponible en la red mientras el agente de impresión está conectado.",
    alreadyJoined: "El agente de impresión ya está vinculado.",
    addressReadOnly: "La dirección del servidor está fijada en el contenedor de este agente.",
    setupChanged: "El estado de la configuración del agente ha cambiado. Inténtalo de nuevo.",
    resetUnavailable: "Ahora no se puede restablecer la conexión de red.",
    noReset: "No hay ningún restablecimiento de red pendiente que cancelar.",
  },
};
