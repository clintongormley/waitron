import { expect, it } from "vitest";
import * as mail from "../../email.js";
import { WAITRON_DEFAULTS as theme } from "../../theme/waitron.js";
const locales = ["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"] as const;
function messages(locale: (typeof locales)[number]) {
  const language = mail.mailLanguage(locale);
  const at = "2026-10-12T12:00:00Z";
  const date = "2026-10-12";
  const sender = "Bistro";
  const timeZone = "UTC";
  const editorName = "Ana";
  const edit = { locale, at, editorName };
  const account = (purpose: Parameters<typeof mail.accountEmail>[1]["purpose"]) =>
    mail.accountEmail(
      theme,
      {
        purpose,
        locale,
        displayName: "Sam",
        actionUrl: "https://box.test/account",
        code: "012345",
        codeExpiresAt: at,
        roles: [{ builtInKey: "staff", name: null }],
      },
      { sender, timeZone, privacyNoticeUrl: "https://box.test/privacy" },
    );
  const due = (daysLeft: number) =>
    mail.certificateReminderEmail(language, { stage: "due", daysLeft, date });
  return {
    invitation: account("invitation"),
    reset: account("password_reset"),
    login: account("sign_in"),
    pin: account("pin_recovery"),
    change: account("email_change"),
    changed: mail.emailChanged({ ...edit, venue: sender }, timeZone),
    removed: mail.roleMembershipEmail({ ...edit, change: "removed" }, "Bar", timeZone),
    security: mail.securityChangeEmail(locale, sender, at, timeZone, { change: "passkey_added" }),
    manager: mail.securityChangeEmail(locale, sender, at, timeZone, {
      change: "pin_changed_by_manager",
      editorName,
    }),
    attendance: mail.attendanceEmail(language, date, sender, "out"),
    hours: mail.monthlyHoursEmail(language, date, at, timeZone, 1),
    today: due(0),
    tomorrow: due(1),
    fortnight: due(14),
    expired: mail.certificateReminderEmail(language, { stage: "expired", date }),
    filing: mail.boxEmailMessage("fiscal.filing_warning", language, sender),
    replaced: mail.boxEmailMessage("start.replaced", language, sender),
    receipt: mail.invoiceEmail(theme, {
      sender,
      locale,
      invoiceNumber: "FS/42",
      invoiceType: "F2",
      total: "19.69",
      receiptMessage: (amount) => "Bistro · " + amount,
      orderUrl: "https://box.test/42",
    }),
    ready: mail.collectionReadyEmail(locale, "es", 42, sender),
    report: mail.dailyReportEmail(theme, {
      sender,
      locale,
      businessDay: date,
      totals: {
        billsClosed: { count: 3, total: "55.00" },
        received: "52.00",
        deferredPayments: "3.00",
        gross: "55.00",
        tips: "1.50",
      },
      salesUrl: "https://box.test/sales",
      stuckOrders: { numbers: [42, 43], more: 2 },
    }),
  };
}

it.each(locales)("preserves the complete subject and plain message in %s", (locale) => {
  const actual = messages(locale);
  for (const kind of Object.keys(actual) as (keyof typeof actual)[]) {
    const { subject, text } = actual[kind];
    expect(subject + "\n" + text, kind).toBe(expected[kind][locales.indexOf(locale)]);
  }
});

it.each([
  [
    "es-ES",
    "Incluye ventas antiguas por 123,45 € sincronizadas desde el servidor anterior.",
    /Incluye cambios antiguos por \S*30,00 € sincronizados desde el servidor anterior\./,
  ],
  [
    "ca-ES",
    "Inclou vendes antigues per 123,45 € sincronitzades des del servidor anterior.",
    /Inclou canvis antics per \S*30,00 € sincronitzats des del servidor anterior\./,
  ],
  [
    "gl-ES",
    "Inclúe vendas antigas por 123,45 € sincronizadas desde o servidor anterior.",
    /Inclúe cambios antigos por \S*30,00 € sincronizados desde o servidor anterior\./,
  ],
])("says in %s what an old box brought back that day", (locale, sales, changes) => {
  const zero = { received: "0.00", deferredPayments: "0.00", gross: "0.00", tips: "0.00" };
  const { text } = mail.dailyReportEmail(theme, {
    sender: "Bar",
    locale,
    businessDay: "2026-12-24",
    totals: { ...zero, billsClosed: { count: 0, total: "0.00" } },
    salesUrl: "https://box.test/sales",
    fromOldBox: { gross: "123.45", received: "-30.00" },
  });
  expect(text).toContain(sales);
  expect(text).toMatch(changes);
});

it.each([
  [" Ana ", "Ana changed the bank account shown on deferred-payment invoices"],
  ["  ", "The bank account shown on deferred-payment invoices was changed"],
])("shows the previous and current accounts for editor %j", (editorName, start) => {
  const { subject, text, details } = mail.boxEmailMessage(
    "venue.bank_account_changed",
    "en",
    "Bistro",
    {
      editorName,
      changedAt: "2026-10-12T12:00:00Z",
      changedAtOffset: 120,
      previousAccount: "1234",
      newAccount: "5678",
    },
  );
  const body = start + " on 12/10/2026 14:00.";
  const check =
    "If you do not recognise this change, check it in Venue settings → Business before issuing any more invoices.";
  expect(subject).toBe("Bistro: the bank account was changed");
  expect(text).toBe(body + "\n\nBefore: 1234\nNow: 5678\n\n" + check);
  expect(details).toEqual({
    body,
    rows: [
      ["Before", "1234"],
      ["Now", "5678"],
    ],
    notice: [check],
  });
});

it.each([
  ["password_changed", "Ha canviat la teva contrasenya."],
  ["passkey_added", "S’ha afegit una clau d’accés al teu compte."],
  ["passkey_removed", "S’ha eliminat una clau d’accés del teu compte."],
  ["authenticator_set_up", "S’ha configurat un autenticador per al teu compte."],
  ["authenticator_removed", "S’ha eliminat l’autenticador del teu compte."],
  ["recovery_codes_regenerated", "S’han regenerat els teus codis de recuperació."],
  ["email_changed", "Ha canviat la teva adreça de correu d’accés."],
  ["google_connected", "S’ha connectat l’accés amb Google al teu compte."],
  ["google_disconnected", "S’ha desconnectat l’accés amb Google del teu compte."],
] as const)("says in Catalan what %s changed", (change, sentence) => {
  const at = "2026-10-12T12:00:00Z";
  expect(mail.securityChangeEmail("ca-ES", "Bistro", at, "UTC", { change }).text).toContain(
    `Bistro: ${sentence} Canvi fet el 12 d’oct. 2026 12:00 UTC.`,
  );
});

it.each([
  ["ca-ES", "Corregeix les hores quan tornis a fitxar l’entrada."],
  ["ca-ES-valencia", "Corregix les hores quan tornes a fitxar l’entrada."],
] as const)("elides the article before the first of the month in %s", (language, fix) => {
  expect(mail.attendanceEmail(language, "2026-10-01", "Bistro", "in").text).toBe(
    "A Bistro, l’1 d’oct. 2026 no vas fitxar l’entrada. " + fix,
  );
});

const expected = {
  filing: [
    "Bistro: the tax agency may not have some invoices\nSome invoices from Bistro may not be registered with the tax agency (AEAT). Check Alerts in the dashboard.",
    "Bistro: puede que la Agencia Tributaria no tenga algunas facturas\nPuede que algunas facturas de Bistro no consten en la Agencia Tributaria (AEAT). Consulta Avisos en el panel de gestión.",
    "Bistro: pot ser que l’Agència Tributària no tingui algunes factures\nPot ser que algunes factures de Bistro no constin a l’Agència Tributària (AEAT). Consulta Avisos al tauler.",
    "Bistro: pot ser que l’Agència Tributària no tinga algunes factures\nPot ser que algunes factures de Bistro no consten a l’Agència Tributària (AEAT). Consulta Avisos al tauler.",
    "Bistro: pode que a Axencia Tributaria non teña algunhas facturas\nPode que algunhas facturas de Bistro non consten na Axencia Tributaria (AEAT). Consulta Avisos no panel.",
  ],
  invitation: [
    "Set up your Waitron account\nBistro\n\nHello Sam\nYour roles: Staff.\nTemporary password: 012345\nExpires: 12 Oct 2026 12:00 UTC\n\nEnter it in Password at https://box.test/account or enter these six digits on your till.\n\nIf you did not expect this email, you can ignore it.\n\nPrivacy notice\nhttps://box.test/privacy",
    "Configura tu cuenta de Waitron\nBistro\n\nHola, Sam\nTus roles: Empleado.\nContraseña temporal: 012345\nCaduca: 12 oct 2026 12:00 UTC\n\nIntrodúcela en el campo Contraseña en https://box.test/account o introduce estos seis dígitos en tu caja.\n\nSi no esperabas este correo, puedes ignorarlo.\n\nAviso de privacidad\nhttps://box.test/privacy",
    "Configura el teu compte de Waitron\nBistro\n\nHola, Sam\nEls teus rols: Personal.\nContrasenya temporal: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nIntrodueix-la al camp Contrasenya a https://box.test/account o introdueix aquests sis dígits a la caixa.\n\nSi no esperaves aquest correu, el pots ignorar.\n\nAvís de privacitat\nhttps://box.test/privacy",
    "Configura el teu compte de Waitron\nBistro\n\nHola, Sam\nEls teus rols: Personal.\nContrasenya temporal: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nIntroduïx-la al camp Contrasenya a https://box.test/account o introduïx estos sis dígits a la caixa.\n\nSi no esperaves este correu, el pots ignorar.\n\nAvís de privacitat\nhttps://box.test/privacy",
    "Configura a túa conta de Waitron\nBistro\n\nOla, Sam\nOs teus roles: Persoal.\nContrasinal temporal: 012345\nCaduca: 12 out. 2026 12:00 UTC\n\nIntrodúceo no campo Contrasinal en https://box.test/account ou introduce estes seis díxitos no punto de venda.\n\nSe non agardabas este correo, podes ignoralo.\n\nAviso de privacidade\nhttps://box.test/privacy",
  ],
  reset: [
    "Reset your Waitron password\nBistro\n\nHello Sam\nTemporary password: 012345\nExpires: 12 Oct 2026 12:00 UTC\n\nhttps://box.test/account\n\nPrivacy notice\nhttps://box.test/privacy",
    "Restablece tu contraseña de Waitron\nBistro\n\nHola, Sam\nContraseña temporal: 012345\nCaduca: 12 oct 2026 12:00 UTC\n\nhttps://box.test/account\n\nAviso de privacidad\nhttps://box.test/privacy",
    "Restableix la teva contrasenya de Waitron\nBistro\n\nHola, Sam\nContrasenya temporal: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nhttps://box.test/account\n\nAvís de privacitat\nhttps://box.test/privacy",
    "Restablix la teua contrasenya de Waitron\nBistro\n\nHola, Sam\nContrasenya temporal: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nhttps://box.test/account\n\nAvís de privacitat\nhttps://box.test/privacy",
    "Restablece o teu contrasinal de Waitron\nBistro\n\nOla, Sam\nContrasinal temporal: 012345\nCaduca: 12 out. 2026 12:00 UTC\n\nhttps://box.test/account\n\nAviso de privacidade\nhttps://box.test/privacy",
  ],
  pin: [
    "Reset your Waitron PIN\nBistro\n\nHello Sam\nPIN recovery code: 012345\nExpires: 12 Oct 2026 12:00 UTC\n\nUse these six digits in 'Forgot PIN?' on your till.\n\nPrivacy notice\nhttps://box.test/privacy",
    "Restablece tu PIN de Waitron\nBistro\n\nHola, Sam\nCódigo de recuperación del PIN: 012345\nCaduca: 12 oct 2026 12:00 UTC\n\nUsa estos seis dígitos en «¿Has olvidado el PIN?» en tu caja.\n\nAviso de privacidad\nhttps://box.test/privacy",
    "Restableix el teu PIN de Waitron\nBistro\n\nHola, Sam\nCodi de recuperació del PIN: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nFes servir aquests sis dígits a «Has oblidat el PIN?» a la caixa.\n\nAvís de privacitat\nhttps://box.test/privacy",
    "Restablix el teu PIN de Waitron\nBistro\n\nHola, Sam\nCodi de recuperació del PIN: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nFes servir estos sis dígits a «Has oblidat el PIN?» a la caixa.\n\nAvís de privacitat\nhttps://box.test/privacy",
    "Restablece o teu PIN de Waitron\nBistro\n\nOla, Sam\nCódigo de recuperación do PIN: 012345\nCaduca: 12 out. 2026 12:00 UTC\n\nUsa estes seis díxitos en «Esqueciches o PIN?» no punto de venda.\n\nAviso de privacidade\nhttps://box.test/privacy",
  ],
  login: [
    "Your Waitron login code\nBistro\n\nHello Sam\nCode: 012345\nExpires: 12 Oct 2026 12:00 UTC\n\nEnter it only at https://box.test/account.\n\nIf you were not logging in, somebody else used your password. Without this code, they cannot log in from outside the restaurant. Change your password in Account settings.\n\nPrivacy notice\nhttps://box.test/privacy",
    "Tu código para iniciar sesión en Waitron\nBistro\n\nHola, Sam\nCódigo: 012345\nCaduca: 12 oct 2026 12:00 UTC\n\nIntrodúcelo solo en https://box.test/account.\n\nSi no estabas iniciando sesión, otra persona ha usado tu contraseña. Sin este código, no puede entrar desde fuera del restaurante. Cambia tu contraseña en Configuración de la cuenta.\n\nAviso de privacidad\nhttps://box.test/privacy",
    "El teu codi per iniciar sessió a Waitron\nBistro\n\nHola, Sam\nCodi: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nIntrodueix-lo només a https://box.test/account.\n\nSi no estaves iniciant sessió, algú altre ha fet servir la teva contrasenya. Sense aquest codi, no pot entrar des de fora del restaurant. Canvia la contrasenya a Configuració del compte.\n\nAvís de privacitat\nhttps://box.test/privacy",
    "El teu codi per a iniciar sessió a Waitron\nBistro\n\nHola, Sam\nCodi: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nIntroduïx-lo només a https://box.test/account.\n\nSi no estaves iniciant sessió, algú altre ha usat la teua contrasenya. Sense este codi, no pot entrar des de fora del restaurant. Canvia la contrasenya a Configuració del compte.\n\nAvís de privacitat\nhttps://box.test/privacy",
    "O teu código para iniciar sesión en Waitron\nBistro\n\nOla, Sam\nCódigo: 012345\nCaduca: 12 out. 2026 12:00 UTC\n\nIntrodúceo só en https://box.test/account.\n\nSe non estabas iniciando sesión, outra persoa usou o teu contrasinal. Sen este código, non pode entrar desde fóra do restaurante. Cambia o contrasinal en Configuración da conta.\n\nAviso de privacidade\nhttps://box.test/privacy",
  ],
  change: [
    "Confirm your new Waitron email\nBistro\n\nHello Sam\nCode: 012345\nExpires: 12 Oct 2026 12:00 UTC\n\nOpen Account settings:\nhttps://box.test/account\n\nEnter this code in Account settings to confirm your new email address.\n\nIf you did not expect this email, you can ignore it.\n\nPrivacy notice\nhttps://box.test/privacy",
    "Confirma tu nuevo correo de Waitron\nBistro\n\nHola, Sam\nCódigo: 012345\nCaduca: 12 oct 2026 12:00 UTC\n\nAbre Configuración de la cuenta:\nhttps://box.test/account\n\nIntroduce este código en Configuración de la cuenta para confirmar tu nueva dirección de correo.\n\nSi no esperabas este correo, puedes ignorarlo.\n\nAviso de privacidad\nhttps://box.test/privacy",
    "Confirma el teu nou correu de Waitron\nBistro\n\nHola, Sam\nCodi: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nObre Configuració del compte:\nhttps://box.test/account\n\nIntrodueix aquest codi a Configuració del compte per confirmar la teva nova adreça de correu.\n\nSi no esperaves aquest correu, el pots ignorar.\n\nAvís de privacitat\nhttps://box.test/privacy",
    "Confirma el teu nou correu de Waitron\nBistro\n\nHola, Sam\nCodi: 012345\nCaduca: 12 d’oct. 2026 12:00 UTC\n\nObri Configuració del compte:\nhttps://box.test/account\n\nIntroduïx este codi a Configuració del compte per a confirmar la teua nova adreça de correu.\n\nSi no esperaves este correu, el pots ignorar.\n\nAvís de privacitat\nhttps://box.test/privacy",
    "Confirma o teu novo correo de Waitron\nBistro\n\nOla, Sam\nCódigo: 012345\nCaduca: 12 out. 2026 12:00 UTC\n\nAbre Configuración da conta:\nhttps://box.test/account\n\nIntroduce este código en Configuración da conta para confirmar o teu novo enderezo de correo.\n\nSe non agardabas este correo, podes ignoralo.\n\nAviso de privacidade\nhttps://box.test/privacy",
  ],
  changed: [
    "Your sign-in email was changed\nAna changed the email address you sign in with at Bistro on 12 Oct 2026 12:00 UTC. Messages for your account now go to the new address.",
    "Se cambió tu correo de acceso\nAna cambió el correo con el que entras en Bistro el 12 oct 2026 12:00 UTC. Los mensajes de tu cuenta ahora van a la nueva dirección.",
    "Ha canviat el teu correu d’accés\nAna ha canviat el correu amb què accedeixes a Bistro el 12 d’oct. 2026 12:00 UTC. Ara els missatges del teu compte s’envien a la nova adreça.",
    "Ha canviat el teu correu d’accés\nAna ha canviat el correu amb què accedixes a Bistro el 12 d’oct. 2026 12:00 UTC. Ara els missatges del teu compte s’envien a la nova adreça.",
    "Cambiouse o teu correo de acceso\nAna cambiou o correo co que accedes a Bistro o 12 out. 2026 12:00 UTC. Agora as mensaxes da túa conta envíanse ao novo enderezo.",
  ],
  removed: [
    "Role removed: Bar\nAna removed you from Bar on 12 Oct 2026 12:00 UTC.",
    "Rol quitado: Bar\nAna te quitó del rol Bar el 12 oct 2026 12:00 UTC.",
    "Rol retirat: Bar\nAna t’ha retirat el rol Bar el 12 d’oct. 2026 12:00 UTC.",
    "Rol retirat: Bar\nAna t’ha retirat el rol Bar el 12 d’oct. 2026 12:00 UTC.",
    "Rol retirado: Bar\nAna retirouche o rol Bar o 12 out. 2026 12:00 UTC.",
  ],
  security: [
    "Your account security changed\nBistro: A passkey was added to your account. Changed on 12 Oct 2026 12:00 UTC.\n\nIf this was not you, sign in, remove any login method you don't recognise and change your password; if you can't sign in, ask a venue administrator to reset your login.",
    "Cambió la seguridad de tu cuenta\nBistro: Se añadió una llave de acceso a tu cuenta. Cambio realizado el 12 oct 2026 12:00 UTC.\n\nSi no has sido tú, entra, elimina cualquier método de acceso que no reconozcas y cambia tu contraseña; si no puedes entrar, pide a un administrador del local que restablezca tu acceso.",
    "Ha canviat la seguretat del teu compte\nBistro: S’ha afegit una clau d’accés al teu compte. Canvi fet el 12 d’oct. 2026 12:00 UTC.\n\nSi no has estat tu, accedeix al teu compte, elimina qualsevol mètode d’accés que no reconeguis i canvia la contrasenya. Si no hi pots accedir, demana a un administrador del local que et restableixi l’accés.",
    "Ha canviat la seguretat del teu compte\nBistro: S’ha afegit una clau d’accés al teu compte. Canvi fet el 12 d’oct. 2026 12:00 UTC.\n\nSi no has sigut tu, accedix al teu compte, elimina qualsevol mètode d’accés que no reconegues i canvia la contrasenya. Si no hi pots accedir, demana a un administrador del local que et restablisca l’accés.",
    "Cambiou a seguridade da túa conta\nBistro: Engadiuse unha clave de acceso á túa conta. Cambio realizado o 12 out. 2026 12:00 UTC.\n\nSe non fuches ti, accede á túa conta, elimina os métodos de acceso que non recoñezas e cambia o contrasinal. Se non podes acceder, pídelle a un administrador do local que restableza o teu acceso.",
  ],
  manager: [
    "Your Waitron PIN was changed\nAna has changed your PIN at Bistro on 12 Oct 2026 12:00 UTC.",
    "Se cambió tu PIN de Waitron\nAna ha cambiado tu PIN en Bistro el 12 oct 2026 12:00 UTC.",
    "Ha canviat el teu PIN de Waitron\nAna ha canviat el teu PIN a Bistro el 12 d’oct. 2026 12:00 UTC.",
    "Ha canviat el teu PIN de Waitron\nAna ha canviat el teu PIN a Bistro el 12 d’oct. 2026 12:00 UTC.",
    "Cambiouse o teu PIN de Waitron\nAna cambiou o teu PIN en Bistro o 12 out. 2026 12:00 UTC.",
  ],
  attendance: [
    "Missing clock times: 12 Oct 2026\nOn 12 Oct 2026 at Bistro, you did not clock out. Fix your hours at your next clock-in.",
    "Fichajes pendientes: 12 oct 2026\nEl 12 oct 2026, en Bistro, faltó fichar la salida. Corrige las horas en tu próximo fichaje de entrada.",
    "Fitxatges pendents: 12 d’oct. 2026\nA Bistro, el 12 d’oct. 2026 no vas fitxar la sortida. Corregeix les hores quan tornis a fitxar l’entrada.",
    "Fitxatges pendents: 12 d’oct. 2026\nA Bistro, el 12 d’oct. 2026 no vas fitxar l’eixida. Corregix les hores quan tornes a fitxar l’entrada.",
    "Fichaxes pendentes: 12 out. 2026\nO 12 out. 2026, en Bistro, faltouche fichar a saída. Corrixe as horas a próxima vez que fiches a entrada.",
  ],
  hours: [
    "Review hours for October 2026\n1 issue is open. Hours for October 2026 close on 12 Oct 2026 12:00 UTC.",
    "Revisa las horas de octubre de 2026\nHay 1 asunto pendiente. Las horas de octubre de 2026 se cierran el 12 oct 2026 12:00 UTC.",
    "Revisa les hores d’octubre del 2026\nHi ha 1 incidència pendent. Les hores d’octubre del 2026 es tanquen el 12 d’oct. 2026 12:00 UTC.",
    "Revisa les hores d’octubre del 2026\nHi ha 1 incidència pendent. Les hores d’octubre del 2026 es tanquen el 12 d’oct. 2026 12:00 UTC.",
    "Revisa as horas de outubro de 2026\nHai 1 incidencia pendente. As horas de outubro de 2026 péchanse o 12 out. 2026 12:00 UTC.",
  ],
  today: [
    "AEAT certificate expires today (12 Oct 2026)\nThe AEAT certificate expires today (12 Oct 2026). Install the new one in Venue settings before it expires, or fiscal records will wait.",
    "El certificado de la AEAT caduca hoy (12 oct 2026)\nEl certificado de la AEAT caduca hoy (12 oct 2026). Instala el nuevo en Ajustes del local antes de que caduque o los registros fiscales quedarán en espera.",
    "El certificat de l’AEAT caduca avui (12 d’oct. 2026)\nEl certificat de l’AEAT caduca avui (12 d’oct. 2026). Instal·la el nou certificat a «Ajustos del local» abans que caduqui o els registres fiscals quedaran en espera.",
    "El certificat de l’AEAT caduca hui (12 d’oct. 2026)\nEl certificat de l’AEAT caduca hui (12 d’oct. 2026). Instal·la el nou certificat a «Ajustos del local» abans que caduque o els registres fiscals quedaran en espera.",
    "O certificado da AEAT caduca hoxe (12 out. 2026)\nO certificado da AEAT caduca hoxe (12 out. 2026). Instala o novo certificado en «Axustes do local» antes de que caduque ou os rexistros fiscais quedarán en espera.",
  ],
  tomorrow: [
    "AEAT certificate expires on 12 Oct 2026\nThe AEAT certificate expires on 12 Oct 2026, in 1 day. Install the new one in Venue settings before then, or fiscal records will wait.",
    "El certificado de la AEAT caduca el 12 oct 2026\nEl certificado de la AEAT caduca el 12 oct 2026, dentro de 1 día. Instala el nuevo en Ajustes del local antes de esa fecha o los registros fiscales quedarán en espera.",
    "El certificat de l’AEAT caduca el 12 d’oct. 2026\nEl certificat de l’AEAT caduca el 12 d’oct. 2026, d’aquí a 1 dia. Instal·la el nou certificat a «Ajustos del local» abans d’aquesta data o els registres fiscals quedaran en espera.",
    "El certificat de l’AEAT caduca el 12 d’oct. 2026\nEl certificat de l’AEAT caduca el 12 d’oct. 2026, d’ací a 1 dia. Instal·la el nou certificat a «Ajustos del local» abans d’esta data o els registres fiscals quedaran en espera.",
    "O certificado da AEAT caduca o 12 out. 2026\nO certificado da AEAT caduca o 12 out. 2026, dentro de 1 día. Instala o novo certificado en «Axustes do local» antes desa data ou os rexistros fiscais quedarán en espera.",
  ],
  fortnight: [
    "AEAT certificate expires on 12 Oct 2026\nThe AEAT certificate expires on 12 Oct 2026, in 14 days. Install the new one in Venue settings before then, or fiscal records will wait.",
    "El certificado de la AEAT caduca el 12 oct 2026\nEl certificado de la AEAT caduca el 12 oct 2026, dentro de 14 días. Instala el nuevo en Ajustes del local antes de esa fecha o los registros fiscales quedarán en espera.",
    "El certificat de l’AEAT caduca el 12 d’oct. 2026\nEl certificat de l’AEAT caduca el 12 d’oct. 2026, d’aquí a 14 dies. Instal·la el nou certificat a «Ajustos del local» abans d’aquesta data o els registres fiscals quedaran en espera.",
    "El certificat de l’AEAT caduca el 12 d’oct. 2026\nEl certificat de l’AEAT caduca el 12 d’oct. 2026, d’ací a 14 dies. Instal·la el nou certificat a «Ajustos del local» abans d’esta data o els registres fiscals quedaran en espera.",
    "O certificado da AEAT caduca o 12 out. 2026\nO certificado da AEAT caduca o 12 out. 2026, dentro de 14 días. Instala o novo certificado en «Axustes do local» antes desa data ou os rexistros fiscais quedarán en espera.",
  ],
  expired: [
    "AEAT certificate expired on 12 Oct 2026\nThe AEAT certificate expired on 12 Oct 2026. Sales continue, but fiscal records wait until you install a new one in Venue settings.",
    "El certificado de la AEAT caducó el 12 oct 2026\nEl certificado de la AEAT caducó el 12 oct 2026. Las ventas continúan, pero los registros fiscales esperan hasta que instales uno nuevo en Ajustes del local.",
    "El certificat de l’AEAT va caducar el 12 d’oct. 2026\nEl certificat de l’AEAT va caducar el 12 d’oct. 2026. Les vendes continuen, però els registres fiscals queden en espera fins que n’instal·lis un de nou a «Ajustos del local».",
    "El certificat de l’AEAT va caducar el 12 d’oct. 2026\nEl certificat de l’AEAT va caducar el 12 d’oct. 2026. Les vendes continuen, però els registres fiscals queden en espera fins que n’instal·les un de nou a «Ajustos del local».",
    "O certificado da AEAT caducou o 12 out. 2026\nO certificado da AEAT caducou o 12 out. 2026. As vendas continúan, pero os rexistros fiscais quedan en espera ata que instales un novo certificado en «Axustes do local».",
  ],
  replaced: [
    "Bistro: this box was replaced\nThe replacement is now this venue’s main box. Leave this box switched off. To move service back here, shut down the replacement and restore its latest backup onto this box.",
    "Bistro: se ha sustituido este servidor\nEl servidor de sustitución es ahora el principal del local. Deja este servidor apagado. Para volver a usar este servidor, apaga el servidor de sustitución y restaura aquí su copia de seguridad más reciente.",
    "Bistro: aquest servidor s’ha substituït\nEl servidor de substitució és ara el principal del local. Deixa aquest servidor apagat. Per tornar a fer servir aquest servidor, apaga el servidor de substitució i restaura’n la còpia de seguretat més recent en aquest servidor.",
    "Bistro: este servidor s’ha substituït\nEl servidor de substitució és ara el principal del local. Deixa este servidor apagat. Per a tornar a fer servir este servidor, apaga el servidor de substitució i restaura’n la còpia de seguretat més recent en este servidor.",
    "Bistro: este servidor foi substituído\nO novo servidor é agora o servidor principal do local. Deixa este servidor apagado. Para volver prestar o servizo aquí, apaga o novo servidor e restaura neste a última copia de seguridade do novo.",
  ],
  receipt: [
    "Simplified invoice FS/42\nBistro\nSimplified invoice FS/42\nTotal\n€19.69\n\nBistro · €19.69\n\nView order:\nhttps://box.test/42",
    "Factura simplificada FS/42\nBistro\nFactura simplificada FS/42\nTotal\n19,69 €\n\nBistro · 19,69 €\n\nVer pedido:\nhttps://box.test/42",
    "Factura simplificada FS/42\nBistro\nFactura simplificada FS/42\nTotal\n19,69 €\n\nBistro · 19,69 €\n\nVeure comanda:\nhttps://box.test/42",
    "Factura simplificada FS/42\nBistro\nFactura simplificada FS/42\nTotal\n19,69 €\n\nBistro · 19,69 €\n\nVeure comanda:\nhttps://box.test/42",
    "Factura simplificada FS/42\nBistro\nFactura simplificada FS/42\nTotal\n19,69 €\n\nBistro · 19,69 €\n\nVer pedido:\nhttps://box.test/42",
  ],
  ready: [
    "Your order 42 is ready\nYour order 42 is ready\nBistro",
    "Tu pedido 42 está listo\nTu pedido 42 está listo\nBistro",
    "La teva comanda 42 està a punt\nLa teva comanda 42 està a punt\nBistro",
    "La teua comanda 42 està a punt\nLa teua comanda 42 està a punt\nBistro",
    "O teu pedido 42 está listo\nO teu pedido 42 está listo\nBistro",
  ],
  report: [
    "Sales & takings · 12 Oct 2026\nBistro\nSales & takings\n12 Oct 2026\nTotal including VAT\n€55.00\n\nThe box could not close orders 42, 43 and 2 more at the end of the day. These totals may leave out some or all of them.\n\nBills closed  3 · €55.00\nPayments received  €52.00\nTips  €1.50\nDeferred payments  €3.00\n\nView full report:\nhttps://box.test/sales",
    "Ventas y recaudación · 12 oct 2026\nBistro\nVentas y recaudación\n12 oct 2026\nTotal con IVA\n55,00 €\n\nEl servidor no pudo cerrar los pedidos 42, 43 y 2 más al final del día. Puede que estos totales no incluyan una parte de los pedidos o los pedidos enteros.\n\nCuentas cerradas  3 · 55,00 €\nPagos recibidos  52,00 €\nPropinas  1,50 €\nPagos aplazados  3,00 €\n\nVer informe completo:\nhttps://box.test/sales",
    "Vendes i cobraments · 12 d’oct. 2026\nBistro\nVendes i cobraments\n12 d’oct. 2026\nTotal amb IVA\n55,00 €\n\nEl servidor no ha pogut tancar les comandes 42, 43 i 2 més al final de la jornada. Pot ser que aquests totals no incloguin una part de les comandes o les comandes senceres.\n\nComptes tancats  3 · 55,00 €\nPagaments rebuts  52,00 €\nPropines  1,50 €\nPagaments ajornats  3,00 €\n\nMostra l’informe complet:\nhttps://box.test/sales",
    "Vendes i cobraments · 12 d’oct. 2026\nBistro\nVendes i cobraments\n12 d’oct. 2026\nTotal amb IVA\n55,00 €\n\nEl servidor no ha pogut tancar les comandes 42, 43 i 2 més al final de la jornada. Pot ser que estos totals no incloguen una part de les comandes o les comandes senceres.\n\nComptes tancats  3 · 55,00 €\nPagaments rebuts  52,00 €\nPropines  1,50 €\nPagaments ajornats  3,00 €\n\nMostra l’informe complet:\nhttps://box.test/sales",
    "Vendas e cobramentos · 12 out. 2026\nBistro\nVendas e cobramentos\n12 out. 2026\nTotal con IVE\n55,00 €\n\nO servidor non puido pechar os pedidos 42, 43 e 2 máis ao final do día. Pode que estes totais non inclúan unha parte dos pedidos ou os pedidos enteiros.\n\nContas pechadas  3 · 55,00 €\nPagamentos recibidos  52,00 €\nPropinas  1,50 €\nPagamentos aprazados  3,00 €\n\nVer informe completo:\nhttps://box.test/sales",
  ],
};
