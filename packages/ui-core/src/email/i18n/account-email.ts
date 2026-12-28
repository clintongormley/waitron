export const ACCOUNT_EMAIL_WORDS = {
  en: {
    loginSubject: "Your Waitron login code",
    loginEntry: (dashboard: string) => `Enter it only at ${dashboard}.`,
    loginWarning:
      "If you were not logging in, somebody else used your password. Without this code, they cannot log in from outside the restaurant. Change your password in Account settings.",
    invitationSubject: "Set up your Waitron account",
    resetSubject: "Reset your Waitron password",
    pinRecoverySubject: "Reset your Waitron PIN",
    changeCodeLabel: "Code",
    pinRecoveryCode: "PIN recovery code",
    pinRecoveryEntry: "Use these six digits in 'Forgot PIN?' on your till.",
    temporaryPassword: "Temporary password",
    codeExpiry: (expiry: string) => `Expires: ${expiry}`,
    emailChangeSubject: "Confirm your new Waitron email",
    hello: (name: string) => `Hello ${name}`,
    yourRoles: (roles: string) => `Your roles: ${roles}.`,
    temporaryPasswordEntry: (dashboard: string) => `Enter it in Password at ${dashboard}.`,
    invitationEntry: (dashboard: string) =>
      `Enter it in Password at ${dashboard} or enter these six digits on your till.`,
    emailChangeLink: "Open Account settings",
    emailChangeCode: "Enter this code in Account settings to confirm your new email address.",
    ignore: "If you did not expect this email, you can ignore it.",
    privacy: "Privacy notice",
  },
  "gl-ES": {
    loginSubject: "O teu código para iniciar sesión en Waitron",
    loginEntry: (dashboard: string) => `Introdúceo só en ${dashboard}.`,
    loginWarning:
      "Se non estabas iniciando sesión, outra persoa usou o teu contrasinal. Sen este código, non pode entrar desde fóra do restaurante. Cambia o contrasinal en Configuración da conta.",
    invitationSubject: "Configura a túa conta de Waitron",
    resetSubject: "Restablece o teu contrasinal de Waitron",
    pinRecoverySubject: "Restablece o teu PIN de Waitron",
    changeCodeLabel: "Código",
    pinRecoveryCode: "Código de recuperación do PIN",
    pinRecoveryEntry: "Usa estes seis díxitos en «Esqueciches o PIN?» no punto de venda.",
    temporaryPassword: "Contrasinal temporal",
    codeExpiry: (expiry: string) => `Caduca: ${expiry}`,
    emailChangeSubject: "Confirma o teu novo correo de Waitron",
    hello: (name: string) => `Ola, ${name}`,
    yourRoles: (roles: string) => `Os teus roles: ${roles}.`,
    temporaryPasswordEntry: (dashboard: string) =>
      `Introdúceo no campo Contrasinal en ${dashboard}.`,
    invitationEntry: (dashboard: string) =>
      `Introdúceo no campo Contrasinal en ${dashboard} ou introduce estes seis díxitos no punto de venda.`,
    emailChangeLink: "Abre Configuración da conta",
    emailChangeCode:
      "Introduce este código en Configuración da conta para confirmar o teu novo enderezo de correo.",
    ignore: "Se non agardabas este correo, podes ignoralo.",
    privacy: "Aviso de privacidade",
  },
  es: {
    loginSubject: "Tu código para iniciar sesión en Waitron",
    loginEntry: (dashboard: string) => `Introdúcelo solo en ${dashboard}.`,
    loginWarning:
      "Si no estabas iniciando sesión, otra persona ha usado tu contraseña. Sin este código, no puede entrar desde fuera del restaurante. Cambia tu contraseña en Configuración de la cuenta.",
    invitationSubject: "Configura tu cuenta de Waitron",
    resetSubject: "Restablece tu contraseña de Waitron",
    pinRecoverySubject: "Restablece tu PIN de Waitron",
    changeCodeLabel: "Código",
    pinRecoveryCode: "Código de recuperación del PIN",
    pinRecoveryEntry: "Usa estos seis dígitos en «¿Has olvidado el PIN?» en tu caja.",
    temporaryPassword: "Contraseña temporal",
    codeExpiry: (expiry: string) => `Caduca: ${expiry}`,
    emailChangeSubject: "Confirma tu nuevo correo de Waitron",
    hello: (name: string) => `Hola, ${name}`,
    yourRoles: (roles: string) => `Tus roles: ${roles}.`,
    temporaryPasswordEntry: (dashboard: string) =>
      `Introdúcela en el campo Contraseña en ${dashboard}.`,
    invitationEntry: (dashboard: string) =>
      `Introdúcela en el campo Contraseña en ${dashboard} o introduce estos seis dígitos en tu caja.`,
    emailChangeLink: "Abre Configuración de la cuenta",
    emailChangeCode:
      "Introduce este código en Configuración de la cuenta para confirmar tu nueva dirección de correo.",
    ignore: "Si no esperabas este correo, puedes ignorarlo.",
    privacy: "Aviso de privacidad",
  },
  "ca-ES": {
    loginSubject: "El teu codi per iniciar sessió a Waitron",
    loginEntry: (dashboard: string) => `Introdueix-lo només a ${dashboard}.`,
    loginWarning:
      "Si no estaves iniciant sessió, algú altre ha fet servir la teva contrasenya. Sense aquest codi, no pot entrar des de fora del restaurant. Canvia la contrasenya a Configuració del compte.",
    invitationSubject: "Configura el teu compte de Waitron",
    resetSubject: "Restableix la teva contrasenya de Waitron",
    pinRecoverySubject: "Restableix el teu PIN de Waitron",
    changeCodeLabel: "Codi",
    pinRecoveryCode: "Codi de recuperació del PIN",
    pinRecoveryEntry: "Fes servir aquests sis dígits a «Has oblidat el PIN?» a la caixa.",
    temporaryPassword: "Contrasenya temporal",
    codeExpiry: (expiry: string) => `Caduca: ${expiry}`,
    emailChangeSubject: "Confirma el teu nou correu de Waitron",
    hello: (name: string) => `Hola, ${name}`,
    yourRoles: (roles: string) => `Els teus rols: ${roles}.`,
    temporaryPasswordEntry: (dashboard: string) =>
      `Introdueix-la al camp Contrasenya a ${dashboard}.`,
    invitationEntry: (dashboard: string) =>
      `Introdueix-la al camp Contrasenya a ${dashboard} o introdueix aquests sis dígits a la caixa.`,
    emailChangeLink: "Obre Configuració del compte",
    emailChangeCode:
      "Introdueix aquest codi a Configuració del compte per confirmar la teva nova adreça de correu.",
    ignore: "Si no esperaves aquest correu, el pots ignorar.",
    privacy: "Avís de privacitat",
  },
  "ca-ES-valencia": {
    loginSubject: "El teu codi per a iniciar sessió a Waitron",
    loginEntry: (dashboard: string) => `Introduïx-lo només a ${dashboard}.`,
    loginWarning:
      "Si no estaves iniciant sessió, algú altre ha usat la teua contrasenya. Sense este codi, no pot entrar des de fora del restaurant. Canvia la contrasenya a Configuració del compte.",
    resetSubject: "Restablix la teua contrasenya de Waitron",
    pinRecoverySubject: "Restablix el teu PIN de Waitron",
    pinRecoveryEntry: "Fes servir estos sis dígits a «Has oblidat el PIN?» a la caixa.",
    temporaryPasswordEntry: (dashboard: string) =>
      `Introduïx-la al camp Contrasenya a ${dashboard}.`,
    invitationEntry: (dashboard: string) =>
      `Introduïx-la al camp Contrasenya a ${dashboard} o introduïx estos sis dígits a la caixa.`,
    emailChangeLink: "Obri Configuració del compte",
    emailChangeCode:
      "Introduïx este codi a Configuració del compte per a confirmar la teua nova adreça de correu.",
    ignore: "Si no esperaves este correu, el pots ignorar.",
  },
} as const;
