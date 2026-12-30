# Avisos del Punto de venta

Cuando el servidor necesita atención, tu dispositivo TPV muestra un aviso encima de la pantalla
de servicio. La pantalla del PIN también avisa de que queda poco espacio, de que los cobros
esperan a que se confirme la hora del servidor y de que el restaurante ya vende en otro servidor. Después de iniciar sesión, puedes leer los avisos
en las páginas de fichaje y asistencia. Vuelve a la caja para usar **Abrir cajón** o
**Comprobar la hora**.

Si Waitron no puede verificar este dispositivo para una acción, recarga o vuelve a abrir Waitron en este dispositivo y vuelve a intentarlo.

En el plano de mesas y en la lista del **Mostrador**, toca **×** para cerrar un mensaje rojo.

## Cuando la caja no puede conectar con el servidor {#cannot-open}

Si ves **No se puede conectar con el servidor**, **Ningún servidor acepta ventas** o **El
servidor se está iniciando** en lugar del inicio de sesión, deja la página abierta. La caja vuelve
a comprobar la conexión cuando termina la cuenta atrás. Para comprobarla al momento, toca la
flecha circular. Puedes iniciar sesión en cuanto un servidor acepte ventas.

Si ves **No se puede conectar con el servidor**, comprueba que este dispositivo esté en la red
WiFi del local y que el servidor esté encendido. Si lo está, puede que tengas que
[volver a instalar su certificado](table-service.md#certificate-trust).

Deja la caja abierta mientras vuelve a comprobar la conexión o pulsa **Reintentar**. En **Comprueba tus horas**, pulsa **Reintentar** si no se pudieron cargar.

## Lee la línea de avisos {#notice-line}

La línea muestra primero el aviso más grave, con su texto principal y, tras " · ", su indicación.
Una línea roja significa que algo no se puede guardar. Una ámbar indica que algo necesita
atención y que puedes seguir guardando tu trabajo. Una azul es informativa.

Cuando hay más de un aviso, la línea termina con un número como **+1**. Toca ese número para abrir
la lista de los demás avisos, del más grave al menos grave. La lista aparece bajo la línea y
desplaza la pantalla hacia abajo, así que nunca tapa el pedido. Mientras está abierta, en lugar del
número aparece **Ocultar**: tócalo para cerrar la lista.

No hay botón para cerrar un aviso. En una pantalla de estación, fíjate en el aviso de conexión si
el servidor deja de responder. La lista de avisos para el personal está en los dispositivos TPV.

## Qué significa cada aviso {#notices}

**El cajón no se abrió** significa que la solicitud caducó antes de poder enviarse. Comprueba la
alimentación y la conexión de la impresora y pulsa **Abrir cajón** si aún necesitas abrirlo. Si
se te pide, elige a alguien que pueda autorizar la apertura e introduce su PIN.

**Disco lleno. Waitron no puede funcionar.** cubre tu dispositivo TPV, incluida la
pantalla del PIN. Sigue **Avisa al encargado** para que libere espacio en la
[página Estado del servidor](box-status.md#free-space). Si hay un cobro en curso, comprueba primero
su resultado. Si el aviso indica qué hacer con un cobro, sigue primero esas instrucciones. Mantén
abierta la sesión mientras se libera espacio. En las páginas de fichaje y
asistencia, el aviso dice **No se puede guardar nada: el servidor no tiene espacio**.

**No se pueden registrar ventas: la hora del servidor es incorrecta** es rojo.
La hora del servidor está tan atrasada que no se puede registrar una venta para Hacienda. Hasta que
se corrija, el servidor también rechaza los cobros y las devoluciones. Con **Gestionar servidores** puedes ajustar
la hora desde tu móvil u ordenador en la [página Estado del
servidor](box-status.md#clock-own-device). Justo después de que el servidor arranque, el aviso puede
ofrecer **Comprobar la hora**, como se explica más abajo.

**Los cobros esperan: el servidor espera a que se conecten dispositivos y coincidan con su hora (0
de 2 por ahora) · Comprobar la hora** es rojo. Cuando el servidor arranca sin la hora de internet,
los cobros esperan. Vuelven a funcionar solos en cuanto dos dispositivos TPV están encendidos y
conectados, aunque estén en la pantalla de inicio de sesión, y coinciden con la hora del servidor.
Si no, usa **Comprobar la hora**: mantén la hora del servidor si es correcta, o usa la de este
dispositivo si lo es esa. La pantalla de inicio de sesión y las páginas de fichaje y de asistencia muestran las mismas palabras, sin
**Comprobar la hora**: sal de ellas para usarlo.

**Los cobros esperan: el reloj del servidor ha saltado y no puede comprobar la hora por internet.
Esperando a que los dispositivos coincidan con su hora (0 de 2 por ahora) · Comprobar la hora** es
rojo. El reloj del servidor se ha movido más de un minuto mientras no se ponía en hora por internet,
así que los cobros esperan. Vuelven a funcionar de las mismas maneras.

**Hacienda rechazó una venta porque la fecha del servidor iba adelantada. Los cobros esperan hasta
que alguien compruebe la hora. · Comprobar la hora** es rojo. Que los dispositivos coincidan con el
servidor no vuelve a activar los cobros: usa **Comprobar la hora**.

**Los cobros esperan: el servidor debe abrir antes una numeración de facturas nueva, en cuanto se
confirme su hora · Comprobar la hora** es rojo. Que los dispositivos coincidan con el servidor no
vuelve a activar los cobros: usa **Comprobar la hora** y cobra cuando desaparezca la línea. Si la línea sigue, un encargado o un administrador puede
reiniciar el servidor en la [página Estado del servidor](box-status.md#restart).

Mientras los cobros esperan por la hora del servidor, un botón que inicia un cobro abre
**Los cobros están en pausa**. El pedido sigue abierto. Usa ahí **Comprobar la hora** cuando aparezca, o pulsa **Cerrar**
y cobra cuando desaparezca la línea roja.

**Comprobar la hora** al final de una línea roja de la hora significa que la hora del servidor
está en duda y el servidor no ha podido confirmarla por sí mismo. Pulsa **Comprobar la hora** para
abrir su diálogo; si se muestra primero otro aviso, abre la lista y púlsalo ahí. Puede usarlo
cualquiera con la sesión iniciada en la caja, una vez pasadas las páginas de fichaje y de asistencia.

El diálogo muestra la hora del servidor y la de esta caja. Nadie escribe una hora: lo que se envía es
la hora de la propia caja.

- Cuando las dos horas están a más de un minuto, pregunta cuál es la correcta. Pulsa **Este
  dispositivo** si la hora de la caja es la buena: el reloj del servidor se pone a esa hora. Pulsa **El servidor** si la hora del servidor es la
  buena: cuando una línea roja de la hora dice que los cobros esperan y no se muestra **No se
  pueden registrar ventas**, el servidor mantiene su hora; si no, el diálogo te pide que corrijas la hora de la caja, como
  con **Las dos horas están mal**. Pulsa **Las dos horas están mal** si ninguna lo es.
- Cuando coinciden, pregunta si la hora es correcta. Pulsa **Sí** si lo es. Pulsa **No** si
  no lo es.

Si el diálogo te pide que corrijas la hora de la caja, corrígela en los ajustes de la propia caja y
vuelve a abrir **Comprobar la hora**: el diálogo lee de nuevo la hora de la caja cada vez que se abre.

Se avisa a quienes tienen **Gestionar copias de seguridad, actualizaciones y certificados** cuando el reloj del servidor se pone en hora desde una
caja. Si el
servidor se niega, el diálogo dice por qué encima de sus botones y, cuando volver a intentarlo puede
servir, ofrece **Comprobar otra vez**. Si el [arranque](box-status.md#clock-at-start) del servidor termina con el
diálogo abierto, y internet ha confirmado la hora del servidor, un empleado ya no puede poner el reloj en hora desde una caja: el diálogo lo dice y
ofrece **Acceso de administrador**. Elige a alguien con **Gestionar servidores** y pídele que
introduzca su PIN para ajustar la hora desde esa caja.

**La hora de este dispositivo es incorrecta** es ámbar: el
servidor mantiene su hora por internet, y el reloj de este dispositivo se aleja de ella más de un minuto.

**Queda poco espacio en el servidor** es ámbar. El trabajo se sigue guardando, pero se está
acabando el espacio. Libera espacio antes de que se acabe, en
la [página Estado del servidor](box-status.md#free-space).

**Este restaurante ya vende en otro servidor** es ámbar. El restaurante ha empezado a vender en un
servidor nuevo, y esta caja sigue vinculada al servidor de preparación con el que practicaste. Sigue
cobrando, pero solo son ventas de práctica. Para cobrar ventas reales,
[apaga el servidor de preparación](going-live.md#switch-off) y
[vincula esta caja con el nuevo](devices.md#add-a-device).

**12 ventas sin enviar a Hacienda · Se reintenta solo** es azul. El envío de ventas a Hacienda ha
fallado y el servidor sigue intentándolo por sí solo. Las ventas están registradas en el servidor, así
que puedes seguir vendiendo. Para revisar los registros apartados, abre
[Remisión a la AEAT](fiscal-filing.md) en el panel y consulta **Apartados**.

**Bar no tiene impresora ni pantalla de estación en uso** aparece en ámbar si algún plato enviado a Bar en las últimas 24 horas no tiene ticket impreso. El aviso desaparece cuando Bar tiene una impresora activa o una pantalla de estación. En una caja, la pantalla de estación solo cuenta si la caja se ha conectado al servidor en las últimas 24 horas. Si añades una impresora, debes volver a imprimir manualmente los tickets de los platos ya enviados.

**Impresora «Cocina» no imprime · desde 21:16** es ámbar. Un trabajo enviado a esa impresora a
las 21:16 lleva dos minutos o más sin imprimirse, o el servidor ha dejado de intentar enviarlo. El
aviso de una impresora de estación aparece en todos los dispositivos TPV. El de cualquier otra
impresora aparece en los dispositivos TPV que imprimen en ella sus tickets, sus justificantes de pago
o sus facturas completas. Revisa el papel, la corriente y el cable de la
impresora. El aviso desaparece cuando la impresora imprime algo que se le envió después de ese
trabajo. Si el servidor dejó de intentar enviar algún trabajo, esos dispositivos muestran
**Impresora «Cocina» no pudo imprimir un ticket** en ámbar hasta que se
imprima una reimpresión (una comanda desde la mesa, un ticket desde su venta) o un reenvío desde
**Impresoras**. Un ticket original que no se imprimió también se vuelve a intentar por sí solo cada
10 minutos aproximadamente durante un día después de la venta, así que para imprimirlo ya, abre su
venta en **Cuentas** y pulsa **Imprimir otra vez** o, si ahí no aparece ninguna impresora de tickets,
**Reintentar original**.

Si Waitron no puede conectarse a una impresora de cocina, sigue intentándolo. Si la cuenta sigue
abierta al cierre del día, la comanda pendiente se queda en cola.
Al recuperar la conexión, las comandas pendientes se imprimen solas, de la más antigua a la más reciente.

Si tienes abierto el pedido de una mesa o su carta, **Comanda de cocina sin imprimir** sustituye
al aviso de esa impresora. Desde ahí puedes [reimprimir la comanda](table-service.md#kitchen-ticket-reprint).

**El servidor necesita atención** es un aviso para el que este dispositivo no tiene texto,
quizá de una versión más reciente del servidor.

Si una acción dice **No se ha guardado: el servidor no tiene espacio en disco. Avisa al encargado.**,
avisa al encargado y espera a que se libere espacio antes de reintentarlo. Que se rechace la
impresión de un ticket o justificante, o la apertura del cajón, no anula un pago; no lo cobres otra
vez. Si el mensaje dice que se ha cobrado la tarjeta, no vuelvas a cobrar.

## Cuando se detiene la facturación por un conflicto de identidad {#invoice-conflict}

Elige **Abrir recuperación** junto al rechazo para abrir la recuperación de este servidor en otra
pestaña. Conserva la ventana de pago. Si indica que la tarjeta ya se ha cobrado, no vuelvas a
cobrar. Usa la clave maestra actual y sigue
[Recuperar una identidad de facturación](box-status.md#invoice-conflict).
Puedes cerrar la ventana de pago sin iniciar una recuperación. El cambio de identidad conserva
los resultados de envío y las incidencias existentes.

## Cuando la caja espera al servidor principal {#not-main-server}

Cuando la caja diga **Este servidor ya no es el servidor principal**, espera a que pase al
servidor principal y vuelve a intentarlo. Si ya has cobrado con tarjeta en el datáfono, devuelve
antes el importe ahí.

Si la caja dice **El servidor está comprobando si sigue siendo el principal antes de aceptar ventas**
o **Ningún servidor acepta ventas ahora mismo**, déjala abierta.

## Guarda un informe sobre un problema {#problem-report}

En la pantalla donde eliges tu nombre, abre **Más** (☰) y pulsa **Informar de un problema**.
Una vez iniciada la sesión, abre **Más**, **Este dispositivo** e **Informar de un problema**.
En la página de fichaje o de asistencia, usa el botón encima de la página. Abre la caja por HTTPS
para ver la opción.

Con la sesión iniciada y conexión, describe qué ha pasado y abre **Detalles técnicos** para
revisar el informe. Pulsa **Informar de un problema** para guardarlo en el servidor, donde
pueden leerlo los encargados y administradores. Enviarlo a Waitron Cloud es opcional.

Antes de guardar, abre **Detalles técnicos** para revisar el archivo adjunto para Cloud si está disponible. Incluye los
códigos de error, la versión de Waitron y datos básicos de la instalación.
Para enviar el resumen después de guardar, pulsa **Enviar a Waitron Cloud**. El servidor te avisa
cuando Cloud lo recibe o cuando lo ha guardado para volver a intentar enviarlo más adelante.
Si añades una descripción, queda pendiente de que un administrador la revise en el servidor.
Si eres administrador, puedes enviar tu propia descripción directamente.

Para conservar un archivo, describe qué ha pasado, revisa la vista previa de la descarga y elige
**Descargar informe**. El archivo incluye tu descripción y la actividad reciente de este navegador. No incluyas contraseñas, datos de pago ni información personal en la descripción.
