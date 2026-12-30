# Pasar a ventas reales

Cuando termines de practicar, tu servidor de preparación se convierte en el restaurante de verdad desde el Panel. Se quedan tus productos, mesas, cajas y personal, y se borra todo lo que vendiste para practicar. Hazlo con el local cerrado, porque las cajas se paran mientras el servidor se reinicia.

Si el servidor está conectado a Waitron Cloud, sigue conectado. Los códigos QR impresos de tus cartas dejan de funcionar mientras el servidor se reinicia y vuelve a conectarse, y después abren otra vez las mismas cartas.

## Antes de pasar a En vivo {#before-you-start}

Solo puede hacerlo un administrador cuya cuenta tenga correo electrónico. En modo seguro, Waitron no puede pasar a En vivo. Elige **Pasar a En vivo** en la barra superior del Panel.

La página muestra la razón social y el NIF que llevarán tus facturas y el certificado con el que se envían tus ventas a la AEAT. Si la razón social o el NIF no son correctos, elige **Cambiar** y escribe los correctos. Si el servidor tiene un certificado, un NIF nuevo necesita **Validar certificado** antes de guardar. Si el certificado instalado es de una empresa con otro NIF, elige **Sustituir certificado**, abre el tuyo y escribe ahí tu NIF. Para usar otro certificado, elige **Sustituir certificado**, o **Instalar certificado** si el servidor no tiene ninguno. Todos abren [la misma ventana que Ajustes del local](aeat-certificate.md#dashboard-check). Si el servidor no puede usar su certificado, la página dice por qué, y **Pasar a En vivo** aparece cuando instalas uno que funciona.

**Restaurantes que comparten NIF.** En la página, activa **Otro local usa este mismo NIF** y escribe hasta 6 letras o cifras en **Tus facturas empiezan por**, por ejemplo, B2. Si ya las escribiste en Preparación, aparecen puestas. Usa unas distintas para cada restaurante; solo uno de ellos puede dejar la opción desactivada. Si no, dos servidores pueden usar los mismos números de factura, y la AEAT rechaza las facturas de uno de los restaurantes. Si Waitron Cloud encuentra otro local con el mismo NIF en tu cuenta, la página activa la opción. Te avisa si ese local ya usa tus letras o si los dos dejáis la opción desactivada. La comprobación no incluye otras cuentas y depende de que Waitron Cloud responda. También puede pasar por alto letras repetidas si otro local sigue en Preparación y aún no ha pulsado **Pasar a En vivo**, o si un servidor en vivo aún no ha comunicado sus letras. Revisa lo que has escrito antes de elegir **Pasar a En vivo**, porque con el servidor en vivo ya no se puede cambiar.

**Restaurantes con las mismas letras, o sin ellas.** Pásalos a En vivo de uno en uno. No elijas **Pasar a En vivo** en un servidor mientras otro de los suyos esté pasando a En vivo, se esté configurando o restaurando, esté sustituyendo al principal o esté [recuperando una identidad de facturación en conflicto](box-status.md#invoice-conflict). Abre la página **Pasar a En vivo** solo cuando ese servidor haya terminado. Si para entonces ya la tenías abierta, vuelve a cargarla.

## Qué se borra y qué se queda {#what-stays}

Se borran para siempre todas las ventas, los pedidos abiertos, las reservas, las horas trabajadas y las compras de Preparación, incluidas las reservas futuras. Si crees que querrás volver a verlas, [descarga antes una copia de seguridad](backups.md#download) y guárdala con su [paquete de recuperación](backups.md#recovery-pack). Con ella se restaura un servidor de preparación, no tu restaurante de verdad.

Se quedan:

- Tus productos, cartas, mesas y horarios de apertura.
- Tus usuarios, con las mismas contraseñas, PIN y llaves de acceso, y los turnos desde hoy. Todos menos tú vuelven a iniciar sesión.
- Tus cajas e impresoras. No hace falta vincularlas de nuevo.
- Tus lectores de tarjetas SumUp.
- Los ajustes de tu servidor de correo y de las copias de seguridad.

**Stripe no se queda.** Si lo usas, tus lectores de tarjetas dejan de funcionar hasta que [configures Stripe de nuevo](modules.md#set-up) y los añadas.

## Pasar a En vivo {#go-live}

Marca **Entiendo que no se puede deshacer**, elige **Pasar a En vivo** y confirma que eres tú si te lo pide. La página muestra entonces tres pasos:

- **Comprobando tu certificado con Hacienda**.
- **Configurando el restaurante En vivo**. El servidor prepara sus números de factura desde que abres la página **Pasar a En vivo**. Si eliges **Pasar a En vivo** antes de que pasen unos dos minutos y medio, este paso espera el tiempo que falte. Lo que vendan las cajas mientras tanto sigue siendo de práctica y también se borra.
- **Reiniciando el servidor**. Las cajas vuelven a funcionar cuando vuelve el servidor.

Deja el servidor encendido y la página abierta. Si la cierras, el servidor sigue igualmente: elige **Pasando a En vivo** en la barra superior del Panel para ver por dónde va.

Si el servidor no puede comprobar su hora por internet, la página muestra su hora junto a la de tu dispositivo. Si las dos son correctas, elige **Confirmar la hora**. En ese caso, los dos minutos y medio empiezan a contar cuando eliges **Pasar a En vivo**.

Cuando la página dice que tu restaurante ya está En vivo, todas las ventas son reales y se envían a la AEAT.

## Guardar el paquete de recuperación {#save-pack}

Elige enseguida **Siguiente: paquete de recuperación** y descarga, imprime o copia el paquete. Lo necesitas para abrir tus copias de seguridad, así que guárdalo en un lugar seguro, lejos del servidor. Guarda también el que tenías en Preparación, porque abre tus copias anteriores. Después elige **Ir al Panel**.

Si saliste sin guardarlo, abre **Resumen** y, en **Falta por hacer**, elige **Descargar un nuevo paquete de recuperación**. La misma lista muestra qué más falta, como conectar Stripe.

## Si falla {#if-it-fails}

No se pierde nada de Preparación, y la página dice por qué ha fallado si el servidor lo sabe. Elige el botón que ofrece para esa causa o **Empezar de nuevo**, o elige **Volver a Preparación** para seguir practicando. Si el servidor ya había parado las cajas y no ha podido abrirlas de nuevo, no pueden vender hasta que elijas **Volver a Preparación**.

Si Hacienda ha rechazado tu certificado y crees que ahora lo aceptaría, elige **Validar certificado**, junto al certificado en la página **Pasar a En vivo**, para volver a preguntarle.

Si el servidor se reinicia pero el restaurante En vivo no se abre, el servidor muestra una página propia. Si ofrece **Volver a Preparación**, elígelo e introduce el correo y la contraseña de un administrador o la clave maestra. Si dice que el cambio entre Preparación y En vivo no terminó, elige **Reintentar**. Una vez abierto el restaurante En vivo, no hay vuelta atrás.

## Pasar a En vivo en otro servidor {#another-box}

Hazlo así si el restaurante de verdad va a funcionar en otra máquina. Exportas la configuración con la que has practicado, la importas en un servidor vacío y empiezas a vender allí. Hazlo cuando tengas el local cerrado.

Ten a mano:

- Un servidor vacío. Si solo tienes uno, puedes [restablecerlo](servers.md#reset-this-box) después de descargar la exportación. Se borran entonces sus datos de práctica y sus cajas dejan de funcionar hasta que las vincules de nuevo.
- El archivo del certificado para la AEAT y su contraseña. Consulta [Elige un certificado que la configuración pueda usar](aeat-certificate.md).
- Si usas tu propio servidor de correo, ten a mano el nombre, el usuario y la contraseña. La exportación no los incluye. Consulta [Configura un servidor de correo](email.md#set-up).

Antes de seguir, guarda en otro sitio una copia de seguridad completa del servidor de preparación y su [paquete de recuperación](backups.md#recovery-pack). Con los dos puedes [restaurar la copia](backup-recovery.md#source) en un servidor vacío y volver a empezar.

Para hacer esa copia, [descárgala](backups.md#download) desde el panel del servidor de preparación y conserva el archivo en otro dispositivo.

Cloud puede negarse a conectar el servidor nuevo, por ejemplo con **Esta solicitud no está disponible.** Puede ocurrir si el servidor de preparación tiene una ubicación de copias guardada en Waitron Cloud, aunque hayas desactivado esas copias. En ese caso, el local todavía no se puede conectar y sus cartas en línea siguen en el servidor de preparación. Si ese servidor está conectado a Cloud, usa un segundo servidor en lugar de restablecerlo: después de restablecerlo, sus cartas quedan cerradas hasta que conectes la configuración nueva.

## Exportar tu configuración {#export}

En el servidor de preparación, termina tus cambios y descarga una [exportación de la configuración](backups.md#configuration-export). Lo que cambies después en ese servidor no está en el archivo.

Si el servidor está conectado a Waitron Cloud, descarga la exportación mientras siga conectado y antes de restablecerlo. Solo así conserva el archivo la dirección web de los códigos QR impresos de tus cartas. Deja encendido el servidor de preparación para que sus cartas sigan abiertas hasta que conectes el nuevo.

La exportación no incluye las ventas, los dispositivos vinculados y la impresora que usa cada uno, los datos del proveedor de tarjetas y del servidor de correo, la conexión con Cloud ni los ajustes de las copias de seguridad.

## Configurar el servidor nuevo {#set-up}

**Restaurantes que comparten NIF.** En **Tu local**, activa **Otro local usa este mismo NIF** y escribe hasta 6 letras o cifras en **Tus facturas empiezan por**, por ejemplo, B2. Usa unas distintas para cada restaurante; solo uno de ellos puede dejar la opción desactivada. Si no, dos servidores pueden usar los mismos números de factura, y la AEAT rechaza las facturas de uno de los restaurantes. La configuración no puede comprobarlo: revisa lo que has escrito antes de elegir **Configurar este servidor**, porque con el servidor en vivo ya no se puede cambiar.

**Restaurantes con las mismas letras, o sin ellas.** Configúralos de uno en uno. No configures un servidor mientras otro de los suyos se esté configurando o restaurando, esté pasando a En vivo, esté sustituyendo al principal o esté [recuperando una identidad de facturación en conflicto](box-status.md#invoice-conflict). Abre la página de configuración solo cuando ese servidor haya terminado. Si para entonces ya la tenías abierta, vuelve a cargarla y rellénala otra vez, o espera tres minutos desde que termine el otro servidor antes de elegir **Configurar este servidor**.

Conecta el servidor nuevo a la red del local y enciéndelo. Mientras el de preparación esté encendido, `waitron.local` puede abrir ese, así que usa la dirección con números que muestra la pantalla del nuevo, como `http://192.168.1.21/setup/trust`. Un servidor que has restablecido se sigue abriendo en `waitron.local`.

En la página del certificado del servidor nuevo puede aparecer el aviso «Si el local ya usa Waitron para ventas reales, no instales este certificado.» Las ventas del servidor de preparación son de prueba. Comprueba que la dirección es la del servidor nuevo, instala su certificado y continúa.

Elige **Empezar un restaurante nuevo**. Si la configuración ha encontrado el servidor de preparación, ofrece primero **Unirse como reserva**: no elijas esa opción. **Empezar un restaurante nuevo** está debajo, en **Otras opciones**. Activa **Entiendo que no se puede deshacer** y confirma. Desde ese momento, este servidor envía todas las ventas a la AEAT.

En **Importar una configuración**, elige el archivo, introduce su contraseña y elige **Revisar la configuración**. Elige **Mismo NIF** si va a emitir las facturas la misma empresa, o **NIF nuevo** si va a emitirlas otra. Después rellena los datos de tu cuenta, comprueba los datos del local y añade el certificado. Si usas tu propio servidor de correo, introduce sus datos y elige **Enviar mensaje de prueba**. Revisa el resumen, elige **Configurar este servidor** y mantén la página abierta hasta que termine. Si te pregunta si la hora es correcta, compruébala y responde.

Hasta que el servidor pueda [enviar correos](email.md#set-up), imprime los tickets y las facturas. Las invitaciones al personal y los mensajes para restablecer contraseñas no se pueden enviar por correo.

Guarda el [paquete de recuperación](backups.md#recovery-pack) nuevo. El del servidor de preparación no abre las copias del nuevo.

## Si el servidor de preparación usaba Waitron Cloud {#connect-cloud}

Sáltate este apartado si nunca te has conectado a Cloud. Sirve si elegiste **Mismo NIF** y descargaste la exportación con el servidor de preparación conectado. Si no, los códigos QR impresos no se conservan y el servidor nuevo se conecta a Cloud como un local nuevo.

Las cartas importadas que estaban en línea conservan sus códigos QR impresos, salvo que las elimines o cambies su dirección.

El último paso, **Conectar este local**, no se puede deshacer. Al elegirlo:

- El servidor de preparación pierde el acceso a Cloud.
- Sus copias de seguridad en Waitron Cloud se eliminan a los 30 días.
- Los códigos QR de tus cartas dejan de funcionar unos minutos. Después abren las cartas del servidor nuevo.

En el servidor nuevo, abre **Sistema → Servicios Cloud**, elige **Conectar con Cloud** y después **Abrir Cloud**. Inicia sesión con la cuenta de Cloud propietaria del local, comprueba que Cloud muestra el local correcto y elige **Aprobar este local**. Si Cloud te pide verificar tu identidad, vuelve a elegirlo después.

De nuevo en el servidor, elige **Comprobar conexión**. Comprueba el negocio y elige **Conectar este local**. Pasados unos minutos, escanea un código QR impreso con un móvil para ver que se abre la carta. Puede que el servidor siga diciendo un rato que la dirección pública aún no está lista.

Al cabo de un minuto, más o menos, si el servidor de preparación está encendido y tiene internet, su página **Servicios Cloud** dice **Este restaurante ya vende en otro servidor.** Sus cajas muestran [el mismo aviso](till-notices.md#notices).

## Apagar el servidor de preparación {#switch-off}

Sáltate este apartado si has restablecido tu único servidor.

Las cajas vinculadas al servidor de preparación siguen cobrando ventas de práctica, aunque el nuevo ya esté en marcha. Si el servidor nuevo ha ocupado su lugar en Cloud, muestran el aviso anterior. Si no, la pantalla de pedido no lo indica. En ambos casos, **Efectivo** y **Otro datáfono** muestran **Preparación** junto al título. El ticket lleva siempre la marca de documento de prueba. No son ventas reales y no llegan a la AEAT. Apaga ese servidor antes de vincular ninguna caja con el nuevo y no vuelvas a encenderlo. A los pocos minutos, `waitron.local` abre el servidor nuevo.

## Antes de la primera venta real {#before-first-sale}

Repasa esta lista en el panel del servidor nuevo.

- **Cartas:** las cartas que publicaste durante la preparación llegan publicadas, con los mismos precios, y las versiones programadas conservan su fecha. En **Cartas**, busca las que estén marcadas como **Sin publicar**: las cajas no las ofrecen. Abre cada una que quieras usar, elige **Revisar y publicar** y después **Publicar ahora**.
- **Horario:** abre **Calendario** y comprueba el horario de las cuatro [temporadas](opening-hours.md#seasons). Si no lo cambiaste durante la preparación, es de 10:00 a medianoche, todos los días.
- **Impresoras:** las impresoras USB, Bluetooth y de red siguen activadas o desactivadas, como estaban. Si el servidor nuevo es otra máquina, conéctale las impresoras USB y vuelve a emparejar las Bluetooth. Sigue [Después de importar una configuración](printers.md#after-import), que también explica qué hacer con los agentes de impresión de otros dispositivos y las impresoras de oficina (A4). Después comprueba en **Estaciones de preparación** que cada estación tiene una impresora o una pantalla. Un plato enviado a una estación sin ninguna de las dos no llega a la cocina. Por último, abre **Impresoras** y elige **Imprimir página de prueba** en el menú de la fila de cada impresora que uses.
- **Dispositivos:** en cada caja, móvil y tableta, [instala el certificado del servidor nuevo](table-service.md#certificate-trust) y [vincula el dispositivo](devices.md#add-a-device). Después comprueba en **Dispositivos** qué impresora usa cada caja. Si has restablecido el mismo servidor, su certificado no ha cambiado y solo tienes que vincularlos.
- **Personal:** salvo la tuya, las cuentas importadas todavía no pueden iniciar sesión. Primero comprueba que el servidor puede [enviar correos](email.md#set-up). En **Usuarios**, elige **Habilitar y enviar invitación** en el menú **⋮** de cada persona. Consulta [Acceso a la cuenta](staff.md#account-access).
- **Tarjetas:** [configura tu proveedor de tarjetas](modules.md#set-up) y añade tus lectores.
- **Cuenta bancaria:** si elegiste **NIF nuevo** y cierras cuentas como pago aplazado, [introduce la cuenta bancaria del negocio](table-service.md#business-details).
- **Hora:** si la caja dice que los cobros esperan a la hora del servidor, [confírmala](box-status.md#clock-waiting).
- **Copias de seguridad:** abre **Copias de seguridad** y comprueba que [están activadas](backups.md#archives). Una copia del servidor de preparación restaura un servidor de preparación, no tu restaurante real.
