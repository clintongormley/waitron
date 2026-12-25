# Pasar a ventas reales

Un servidor en modo Preparación no puede pasar a ventas reales. Para abrir el restaurante de verdad, exporta la configuración con la que has practicado, impórtala en un servidor vacío y empieza a vender allí. Hazlo cuando tengas el local cerrado.

## Antes de empezar {#before-you-start}

Ten a mano:

- Un servidor vacío. Si solo tienes uno, puedes [restablecerlo](servers.md#reset-this-box) después de descargar la exportación. Se borran entonces sus datos de práctica y sus cajas dejan de funcionar hasta que las vincules de nuevo.
- El archivo del certificado para la AEAT y su contraseña. Consulta [Elige un certificado que la configuración pueda usar](aeat-certificate.md).
- El nombre, el usuario y la contraseña de tu servidor de correo. La exportación no los incluye. Consulta [Configura un servidor de correo](email.md#set-up).

Antes de seguir, guarda en otro sitio una copia de seguridad completa del servidor de preparación y su [paquete de recuperación](backups.md#recovery-pack). Con los dos puedes [restaurar la copia](backup-recovery.md#source) en un servidor vacío y volver a empezar.

- **Si nunca has configurado las copias de seguridad:** abre **Sistema → Estado del servidor**, elige **Apagar este servidor** y confirma con tu contraseña. Elige **Descargar la copia comprobada** y después **Cancelar y reanudar el trabajo**. Hasta entonces, el servidor no vende.
- **En los demás casos, o si no aparece el botón Apagar este servidor:** comprueba que las [copias programadas](backups.md#archives) están activadas y van a un almacenamiento fuera del servidor. En **Copias de seguridad**, elige **Hacer copia ahora** y espera a que la página muestre la copia nueva fuera del servidor.

Cloud puede negarse a conectar el servidor nuevo, por ejemplo con **Esta solicitud no está disponible.** Puede ocurrir si el servidor de preparación tiene una ubicación de copias guardada en Waitron Cloud, aunque hayas desactivado esas copias. En ese caso, el local todavía no se puede conectar y sus cartas en línea siguen en el servidor de preparación. Si ese servidor está conectado a Cloud, usa un segundo servidor en lugar de restablecerlo: después de restablecerlo, sus cartas quedan cerradas hasta que conectes la configuración nueva.

## Exportar tu configuración {#export}

En el servidor de preparación, termina tus cambios y descarga una [exportación de la configuración](backups.md#configuration-export). Lo que cambies después en ese servidor no está en el archivo.

Si el servidor está conectado a Waitron Cloud, descarga la exportación mientras siga conectado y antes de restablecerlo. Solo así conserva el archivo la dirección web de los códigos QR impresos de tus cartas. Deja encendido el servidor de preparación para que sus cartas sigan abiertas hasta que conectes el nuevo.

La exportación no incluye las ventas, los dispositivos vinculados y la impresora que usa cada uno, los datos del proveedor de tarjetas y del servidor de correo, la conexión con Cloud ni los ajustes de las copias de seguridad.

## Configurar el servidor nuevo {#set-up}

**Un restaurante cada vez.** Si varios restaurantes comparten NIF, no configures un servidor mientras otro de los suyos se esté configurando o restaurando, esté sustituyendo al principal o esté [recuperando una identidad de facturación en conflicto](box-status.md#invoice-conflict). Abre la página de configuración solo cuando ese servidor haya terminado. Si para entonces ya la tenías abierta, vuelve a cargarla y rellénala otra vez, o espera tres minutos desde que termine el otro servidor antes de elegir **Configurar este servidor**. Si no, dos servidores pueden usar los mismos números de factura, y la AEAT rechaza las facturas de uno de los restaurantes.

Conecta el servidor nuevo a la red del local y enciéndelo. Mientras el de preparación esté encendido, `waitron.local` puede abrir ese, así que usa la dirección con números que muestra la pantalla del nuevo, como `http://192.168.1.21/setup/trust`. Un servidor que has restablecido se sigue abriendo en `waitron.local`.

En la página del certificado del servidor nuevo puede aparecer el aviso «Si el local ya usa Waitron para ventas reales, no instales este certificado.» Las ventas del servidor de preparación son de prueba. Comprueba que la dirección es la del servidor nuevo, instala su certificado y continúa.

Elige **Empezar un restaurante nuevo**. Si la configuración ha encontrado el servidor de preparación, ofrece primero **Unirse como reserva**: no elijas esa opción. **Empezar un restaurante nuevo** está debajo, en **Otras opciones**. Activa **Entiendo que no se puede deshacer** y confirma. Desde ese momento, este servidor envía todas las ventas a la AEAT.

En **Importar una configuración**, elige el archivo, introduce su contraseña y elige **Revisar la configuración**. Elige **Mismo NIF** si va a emitir las facturas la misma empresa, o **NIF nuevo** si va a emitirlas otra. Después rellena los datos de tu cuenta, comprueba los datos del local, añade el certificado, introduce tu servidor de correo y elige **Enviar mensaje de prueba**. Revisa el resumen, elige **Configurar este servidor** y mantén la página abierta hasta que termine. Si te pregunta si la hora es correcta, compruébala y responde.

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
- **Personal:** salvo la tuya, las cuentas importadas todavía no pueden iniciar sesión. En **Usuarios**, elige **Habilitar y enviar invitación** en el menú **⋮** de cada persona. Consulta [Acceso a la cuenta](staff.md#account-access).
- **Tarjetas:** [configura tu proveedor de tarjetas](modules.md#set-up) y añade tus lectores.
- **Cuenta bancaria:** si elegiste **NIF nuevo** y cierras cuentas como pago aplazado, [introduce la cuenta bancaria del negocio](table-service.md#business-details).
- **Hora:** si la caja dice que los cobros esperan a la hora del servidor, [confírmala](box-status.md#clock-waiting).
- **Copias de seguridad:** abre **Copias de seguridad** y comprueba que [están activadas](backups.md#archives). Una copia del servidor de preparación restaura un servidor de preparación, no tu restaurante real.
