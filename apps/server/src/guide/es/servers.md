# Servidores

Abre la dirección del servidor para entrar al panel de gestión, o añade `/app/` para abrir la caja. Actualiza los marcadores de la caja y vuelve a añadir el acceso directo a la pantalla de inicio desde la nueva dirección. El navegador conserva su registro como dispositivo.

En un teléfono o una tableta Android, la página puede decir primero que no se encuentra; cuando
Chrome pregunte si puede acceder a los dispositivos de tu red local, permítelo. Una VPN activada en
el dispositivo, como Google VPN, puede impedir que abra `waitron.local`: desactiva la VPN en los
dispositivos que usan la caja.

## Cuando abres el servidor de reserva {#spare}

Si ves **Este es el servidor de reserva del local**, abre el servidor principal para llegar a las
pantallas y los datos del local, con **Abrir el servidor principal** si la página lo muestra. El servidor de reserva no acepta ventas ni ofrece acceso al
panel de gestión.

La página de reserva también te dice cómo ve el servidor de reserva al principal. Si el principal ha
dejado de responder, indica desde hace cuánto y enlaza a la [página de cambio](servers.md#emergency). Si dice
que el servidor de reserva no llega al principal, revisa el cable de red de cada servidor: mientras
no llegue, no podría sustituir al principal si fallara.

## Añadir un servidor de reserva {#adding-a-spare}

Mientras un servidor de reserva que ha terminado de unirse está apagado, el servidor principal espera
en cada inicio hasta que un administrador [le permita tomar el relevo](servers.md#carry-on) o
[lo retire](servers.md#remove-a-spare).

Antes de empezar, comprueba dos cosas en el servidor principal:

- Tiene una clave de las copias, que el servidor de reserva necesita. Si no la tiene, abre **Más** en
  **Copias de seguridad**, entra en **Claves y comprobación** y elige **Cambiar la clave de las copias**.
- La copia en directo, en **Copias de seguridad**, está desactivada. El local copia sus cambios en un solo sitio a
  la vez, y el servidor de reserva ocupa ese sitio. Para añadirlo de todos modos, abre
  la página **Copia en directo** y elige **Desactivar**; tu ubicación de la copia de seguridad deja entonces de recibir los cambios del local y, en
  esta versión, no puede volver a recibirlos mientras el servidor de reserva siga en el local.

También necesitas un dispositivo con la sesión iniciada en el servidor principal con una cuenta que
pueda abrir **Sistema → Servidores**.

El servidor nuevo necesita la misma versión de Waitron que el servidor principal, o una más reciente.

Conecta el servidor nuevo a la red del local y enciéndelo; no necesita conexión a internet. Como
`waitron.local` lleva al servidor principal, abre la URL con la dirección IP que aparece en la pantalla
del servidor nuevo, por ejemplo `http://192.168.1.20/setup/trust`. No hace falta instalar el certificado del
servidor nuevo: acepta el aviso del navegador, elige **Unirse o recuperar** en la primera
pantalla y después **Añadir un servidor de reserva**. Si ahí eliges **Continuar con la configuración**,
«Configura este servidor» dice cuándo encuentra otro servidor Waitron con un restaurante en marcha en
la red y ofrece primero **Unirse como reserva**, que abre la misma página para unirse.

Introduce la dirección del servidor principal por su nombre, `https://waitron.local`, y elige
**Unirse**; su dirección IP, como `https://192.168.1.10`, se rechaza. El servidor nuevo muestra un
código de seis cifras y un enlace a la página Servidores del servidor principal.

En el servidor principal, abre **Sistema → Servidores** (el enlace abre esa página) y elige
**Comprobar** junto a la solicitud. Si los dos servidores muestran el mismo código, elige **Unirse**
en el servidor nuevo y **Añadir como reserva** en el servidor principal, en cualquier orden. Si los
códigos no coinciden, elige **No**.

Si el servidor nuevo dice que la lista de servidores del servidor principal está llena, abre
**Sistema → Servidores** en el servidor principal e inicia sesión. Si ya hay un servidor retirado,
elige **Quitar de la lista** en ese servidor. Si no, elige **Retirar del local** en un servidor que
ya no uses y después **Quitar de la lista**. Elige **Empezar de nuevo** en el servidor nuevo para
obtener otro código.

Deja abierta la página de unión del servidor nuevo. Después, el servidor nuevo recibe su primera
copia por la red del local y se reinicia como servidor de reserva. Su página te pide imprimir su
[código QR](servers.md#switch-label) y pegarlo en el servidor.

Si el servidor nuevo dice **El servidor principal ha retirado este servidor**, abre **Sistema →
Servidores** en el servidor principal e inicia sesión. Si su fila todavía dice **Retirado**, elige
**Quitar de la lista**. En el servidor nuevo, elige **Empezar de nuevo** y confirma. Cuando se
reinicie, abre su página de configuración para pedir un código nuevo.

Si el servidor nuevo dice **Este servidor no se puede unir**, apágalo. En el servidor principal, abre
**Sistema → Servidores**, elige **Retirar del local** en la fila del servidor nuevo y activa las dos
declaraciones; después elige **Quitar de la lista**. [Instala Waitron](another-box.md#install) otra vez en el
servidor nuevo y sigue este apartado desde el principio.

En el servidor principal, abre **Sistema → Servidores** y busca las filas **Servidor principal** y **Servidor de reserva**. En la fila de reserva, comprueba su retraso en segundos y la **Última copia recibida**.
Deja ambos servidores encendidos. Si la copia lleva más de un minuto de retraso o sigue apareciendo **El servidor no puede saber cuándo se hizo la copia**,
comprueba que el servidor de reserva esté conectado a la red del restaurante. **Reconstruyendo la copia** indica que debes dejar ambos servidores encendidos mientras se restaura la copia.

Al cambiar, primero se pone al día la copia de este servidor de reserva. Comprueba la copia que ofrece la página de traspaso antes de cambiar.
La campana y **Estado del servidor** avisan si se retrasa el envío o la aplicación de cambios, o si no se puede contactar con el servidor de reserva durante dos minutos.

Si el servidor de reserva ofrece **Restablecer este servidor** tras interrumpirse la unión,
abre esa pantalla y usa la dirección que muestra para localizar su fila en **Servidores**
en el servidor principal. Sigue las instrucciones de la pantalla de restablecimiento para
elegir **Retirar del local** y **Quitar de la lista**.

## Imprimir un código QR para cada servidor {#switch-label}

El servidor de un restaurante nuevo ofrece su código QR en su página **Configuración completada**, y
un servidor de reserva en su propia página: elige **Imprimir código QR** y pégalo en ese
servidor. Para volver a imprimirlo, abre **Sistema → Servidores** en el servidor
principal, abre el menú de la fila del servidor y elige **Imprimir código QR** y después
**Imprimir**. Si
el servidor principal falla, escanea el código QR del servidor de reserva con cualquier caja o móvil
conectado a la red del local para abrir su [página de cambio](servers.md#emergency).

## Retirar un servidor de reserva {#remove-a-spare}

En el servidor principal, abre **Sistema → Servidores**, abre el menú de la fila del servidor de
reserva y elige **Retirar del local**. Si ha terminado de unirse, apágalo primero y asegúrate de que nadie está restaurando el local desde una copia de seguridad ni pasándolo a otro servidor; después activa las dos declaraciones. Una vez retirado, el servidor principal
deja de esperarlo en cada inicio, y puedes guardar tu ubicación de la copia de seguridad o añadir otro servidor de reserva. Para
volver a usar esa máquina, restablécela desde un terminal y añádela como un nuevo servidor de
reserva. El servidor principal anterior del que este tomó el relevo se borra desde su fila
([más información](servers.md#old-box-returns)).

Si la lista no se carga después de **Retirar del local** o **Quitar de la lista**, elige **Reintentar** para ver la lista actual antes de hacer otro cambio.

## Arrancar en modo seguro {#safe-mode}

Si el servidor principal falla varias veces al arrancar, abre su dirección segura. Si aparece
**Arrancar en modo seguro**, elige esa opción, introduce el correo y la contraseña de un administrador o la clave maestra y confirma.

Puedes seguir tomando pedidos, enviarlos a cocina, imprimir y cobrar en efectivo. Para cobrar con
tarjeta, usa un datáfono independiente. Las reservas se conservan, pero no se ven. Se desactivan
los pedidos en línea y los servicios de Waitron Cloud, incluidas sus copias de seguridad y sus correos.

Si el Panel indica **Desactivado en modo seguro**, deja los ajustes como están. Puedes seguir enviando correos con tu propio servidor de correo.

Mientras las reservas estén desactivadas, no puedes descontar la señal de una reserva de la cuenta. Puedes devolverla después en **Reservas**.
Si solo guardas copias de seguridad en Waitron Cloud, las nuevas versiones no se instalan automáticamente mientras Cloud esté desactivado.

El modo seguro sigue activo aunque reinicies el servidor. Cuando puedas interrumpir el servicio, pulsa **Elegir qué activar** en el Panel. Si se te pide, inicia sesión como administrador. Activa una o varias opciones. Al activar los pedidos en línea también se activa Waitron Cloud.

Pulsa **Activar y reiniciar**. Ninguna caja puede vender mientras se reinicia Waitron. Si no arranca, Waitron vuelve a intentarlo con los ajustes anteriores. El aviso indica qué sigue desactivado. El modo seguro termina cuando no queda nada por activar.

## Restablecer un servidor en modo Demostración o Preparación {#reset-this-box}

Abre **Servidores** desde la dirección del propio servidor y elige **Restablecer este servidor** en el menú de la fila **Este servidor**. Necesitas el permiso **Gestionar servidores**. Si un servidor de reserva sigue formando parte del local, sigue los pasos de [Retirar un servidor de reserva](servers.md#remove-a-spare).

Si tu servidor independiente no arranca y la página de recuperación ofrece **Restablecer este servidor**, puedes elegir esa opción sin iniciar sesión.

En modo Preparación, descarga primero una [exportación de la configuración](backups.md#configuration-export) si quieres reutilizarla. El restablecimiento borra los datos del local, las copias de seguridad locales y la conexión con Waitron Cloud. Guarda la exportación en un lugar al que puedas acceder después del restablecimiento.

Para abrir el restaurante de verdad con la configuración con la que has practicado, sigue [Pasar a ventas reales](going-live.md).

Escribe la palabra que aparece, elige **Restablecer este servidor** y vuelve a iniciar sesión si se te pide. El servidor conserva su certificado. Espera a que se abra la configuración inicial y elige cómo quieres configurar el servidor.

## Iniciar aquí si ha fallado el servidor principal {#emergency}

Si no tienes servidor de reserva y el servidor no arranca, abre su dirección HTTPS en otro dispositivo. Si aparece **Guardar una copia de seguridad**, elige esa opción e introduce la clave maestra. Deja la página abierta y comprueba el archivo en Descargas. Antes de restaurarlo con la clave maestra, apaga el servidor anterior y déjalo apagado. El archivo no incluirá las ventas posteriores. Si la página avisa de que otro servidor no puede arrancar con esta copia, usa una copia anterior.

Usa un servidor de reserva que haya terminado de unirse a este local. Apaga el servidor principal
anterior y mantenlo apagado, porque dos servidores principales encendidos podrían cobrar y enviar
registros por separado. El cambio no se puede deshacer.

Si la pantalla de tu dispositivo TPV se pone roja, déjala abierta. Cuando el
servidor principal vuelva a responder, podrás seguir con tu pedido. Si el servidor de reserva
responde, elige **Cambiar al servidor de reserva**. Para hacer el cambio, inicia sesión en el
servidor de reserva con el permiso **Gestionar servidores**. Cuando el servidor
principal lleva cerca de medio minuto sin responder, una caja, un móvil o el panel que recargue la
dirección habitual del local también llega a esta página. Un reinicio del servidor principal de
más de unos 20 segundos, por ejemplo durante una actualización, también trae aquí a un dispositivo
que recargue; si no querías cambiar, no hagas el cambio y recarga la página cuando el servidor
principal vuelva. Desde cualquier otro dispositivo, abre la dirección HTTPS del
servidor de reserva y añade `/handover/emergency`, por ejemplo
`https://spare.example/handover/emergency`, o escanea el [código QR](servers.md#switch-label) del servidor de reserva.

La página comprueba primero si el servidor principal responde a tu dispositivo. Si responde, la
página dice **El servidor principal responde**: elige **Volver a Punto de venta** (**Volver** si no
llegaste desde una caja) y sigue trabajando. Si aun así necesitas pasar el local, selecciona el encabezado **Aun así
necesito pasar el local a este servidor** para ver el enlace a la página Servidores del servidor
principal y [haz el traspaso](servers.md#hand-over) desde allí; si el servidor principal está
averiado, apágalo y elige **Comprobar otra vez**.

Si el servidor principal no responde, la página dice qué hace el cambio y, cuando el servidor de
reserva lo sabe, desde hace cuánto. Comprueba que el servidor principal está enchufado y que su
cable de red está conectado; si vuelve a funcionar, sigue usándolo. Hasta que elijas **Cambiar a este servidor**, **Volver
a Punto de venta** (**Volver** si no llegaste desde una caja) sale sin cambiar.

Elige **Empezar el cambio**, escribe el correo de un administrador y elige **Continuar**, o elige
una llave de acceso guardada que te ofrezca el campo del correo. Si escribiste el correo, elige **Usar tu llave de acceso**, o
escribe tu contraseña y el código actual del autenticador, si está configurado, y elige
**Identificarse con contraseña**. Escribe la contraseña con cuidado: si es incorrecta, el servidor de reserva se reinicia y
vuelve a poner al día su copia antes de que puedas intentarlo de nuevo.

**Preparando el local** aplica los cambios que el servidor de reserva ya recibió del servidor
principal y después comprueba la copia. El servidor de reserva puede reiniciarse; mantén la página
abierta. Si tarda más de un minuto o no puede, **Usar la copia que guarda este servidor de
reserva** ofrece la copia que ya tiene, normalmente la de cuando se incorporó, sin nada posterior.
Cuando la copia esté comprobada, revisa **Última venta o pedido en esta copia** en la zona horaria
del local. Puede faltar lo posterior. Después elige **Seguir**.

Si falla la preparación automática, puedes usar una copia de seguridad cifrada. En **Preparando
el local**, elige **Usar un archivo de copia de seguridad en su lugar**. Conecta al servidor de
reserva la memoria USB o el disco con la copia, pulsa **Buscar de nuevo**, elige el archivo en
**Archivo de copia de seguridad** y pulsa **Usar esta copia**. Si la clave propia del servidor de
reserva no la abre, la página dice «Esta copia necesita la clave maestra del …»: escribe esa clave
maestra o elige su paquete de recuperación y vuelve a pulsar **Usar esta copia**, o elige
**Elegir otro archivo**. Mantén la página abierta mientras se reinicia y revisa
**Copia de seguridad seleccionada** y su última venta o pedido antes de elegir **Seguir**. Elige una
copia hecha después de que este servidor de reserva se uniera a su principal actual.

Si la página indica «El disco de este servidor está lleno», o que el servidor no puede copiar o
abrir la copia dentro de sus límites de tamaño y espacio libre, libera espacio en el disco del
servidor de reserva antes de volver a elegir la copia de seguridad.

En **Listo para cambiar**, marca las tres declaraciones y explica por qué haces el cambio. Elige **Cambiar a este servidor**. La página **Cambiando a este servidor** comprueba entonces la hora de este
servidor e inicia el local por sí sola; mantén la página abierta mientras se reinicia el servidor.
Solo si este servidor no puede comprobar su hora por internet muestra **Comprueba la hora** con la
hora de este servidor y la de este dispositivo. Si las dos son correctas, elige **Confirmar la
hora**. Si solo es correcta la de este dispositivo, elige **Tu dispositivo tiene la hora correcta**;
si no, corrige la hora de este dispositivo y elige **Volver a comprobar**. Introduces tu contraseña y código una sola vez; si
el código caduca, introduce el código actual cuando se te pida y vuelve a intentar el paso. Con una
llave de acceso, la página te la pide cuando eliges un paso y el servidor de reserva la necesita,
normalmente una vez, y de nuevo solo si la página pasa 15 minutos esperando a que elijas un paso; si en su lugar dice que hay que volver a
comprobar tu llave de acceso, vuelve a elegir el paso (después de **Cambiar a este servidor**, elige
**Volver a intentarlo** o usa tu contraseña). El motivo y las declaraciones se conservan.

Si la copia cambia antes de hacer el cambio, la página vuelve a **Preparando el local**: revisa su
última venta o pedido, elige **Seguir** y vuelve a marcar las tres declaraciones. Si la copia no
supera su comprobación al elegir **Cambiar a este servidor**, la página también vuelve allí: elige
**Volver a intentarlo** o **Usar un archivo de copia de seguridad en su lugar**.

Una vez elegido **Cambiar a este servidor**, al recargar o abrir la dirección en otro
dispositivo se encuentra el cambio; identifícate y elige **Volver a intentarlo**. Un traspaso controlado pendiente
ofrece su página de progreso. Si no se puede verificar la copia con el cambio guardado, para y
conserva los datos de ambos servidores.

Cuando el local se haya iniciado, **Este servidor lleva ahora el local** te pide que no restablezcas el
servidor principal antiguo: puede tener datos que este servidor no tiene. Cuando se vuelva a
encender, envía aquí sus registros de facturación y sus horas trabajadas por sí solo y se retira. Después, elige [**Borrar y retirar**](servers.md#old-box-returns)
para él en la página Servidores de este servidor, en el panel. En la caja, una cuenta que estaba abierta
en la copia pregunta [**¿Ha pagado esta mesa?**](table-service.md#copied-bill) antes de cobrarla.

Si el alojamiento de emergencia está disponible para tu local, la pantalla roja también ofrece **Iniciar el local en la nube**, incluso sin servidor de reserva. La opción aparece en la pantalla de acceso y para todo el personal. [Comprueba qué necesitas](servers.md#cloud-emergency) antes de abrirla.

## Conservar los datos del servidor averiado {#old-box-returns}

Usa el nuevo servidor principal cuando arranque. Conserva el servidor averiado y sus datos para la
devolución. Los registros de facturación con sus hechos de pago registrados, y las horas
trabajadas, pueden volver al nuevo servidor principal; esto no repite pedidos, cambios de existencias, impresiones ni aperturas de
cajón. No borres el servidor anterior mientras necesites sus datos.

Enciende el servidor anterior y mantenlo conectado: devuelve sus registros de facturación y horas
trabajadas por sí solo. También envía registros de facturación de servidores principales
anteriores que el nuevo servidor principal aún no tiene. Hasta que lleguen sus propios registros,
su fila en **Sistema → Servidores** del nuevo servidor principal dice **Esperando a que el servidor
principal anterior devuelva sus registros de facturación y horas trabajadas**, y no se puede volver a
traspasar el local ni retirar ese servidor. La página del propio servidor anterior puede seguir
diciendo que está enviando después de que esa fila deje de esperar; déjalo encendido.

Las ventas y los pagos que devuelve cuentan en **Ventas y recaudación** el día en que llegan, porque los
totales de un día ya no cambian una vez escrito su informe. Si el servidor anterior vendió 123,45 € el día 23 y los devuelve el
24, el informe del 24 incluye esos 123,45 € y lo indica debajo del dinero recibido y debajo de
**Total bruto**. El efectivo que muestra el 24 incluye entonces dinero que entró en un cajón, o fue al
banco, el 23, así que no esperes encontrarlo en el cajón el 24. Cada factura conserva su fecha, y **Modelo 303 (IVA)** la cuenta en el periodo en que se emitió.

Una persona añadida en el servidor anterior después de la copia vuelve deshabilitada, con sus
horas pero sin correo electrónico: añade su nombre, apellidos y correo con **Editar…** y luego
[vuelve a habilitar su cuenta](staff.md#account-access) en lugar de añadirla de nuevo. Si ya
la habías añadido de nuevo, deja deshabilitada la cuenta devuelta: Waitron no permite volver a
habilitarla mientras otra cuenta tenga el mismo nombre. La exportación del registro de jornada
lista las horas de las dos cuentas con ese nombre.

Si alguien fichó la entrada o la salida en los dos servidores alrededor del cambio, revisa las
horas de esa persona ese día y corrígelas ([cómo](staff.md#hours)).

Si el servidor anterior no va a volver nunca con sus datos, elige **No volverá** en el menú de su
fila.

Mientras se siguen esperando sus registros de facturación y horas trabajadas, o después de **No volverá**, el menú de
su fila ofrece también **Borrar y retirar**. Su diálogo avisa de que el servidor principal anterior
no ha devuelto todos sus registros de facturación y horas trabajadas: antes de borrarse, intenta enviarlos una vez
más; después sus bases de datos se apartan en él en lugar de borrarse, y dejan de usarse. Antes de
confirmar, marca que has descargado sus datos o que lo aceptas. El botón **Descargar los datos del
servidor principal anterior** del diálogo, descrito más abajo, también sirve aquí.

Cuando haya devuelto sus registros de facturación y horas trabajadas, **Borrar y retirar** no pide
marcar nada. El
diálogo dice que puede que el servidor principal anterior tenga datos que este servidor no tiene
e indica la dirección del servidor anterior cuando su fila tiene una: ábrela y
[descarga esos datos](servers.md#handed-over) antes de confirmar, porque una vez empezado el borrado
ya no se pueden descargar. O elige **Descargar los datos del servidor principal anterior** debajo
de esa línea: este servidor trae los datos desde el anterior. Si este servidor no puede
conectar con él, usa la propia página del servidor anterior. Una línea de **ATENCIÓN** en el diálogo indica que los registros
recuperados solo están en este servidor hasta que se haga una copia de seguridad. Cuando lo
confirmes, la fila dice **Borrado solicitado**. El servidor principal anterior se borra y sale de la
lista la próxima vez que esté encendido y pueda conectar con este servidor, y se reinicia en la
primera página de la configuración: desde ahí,
[vuelve a añadirlo como servidor de reserva](servers.md#adding-a-spare), comparando el código que
muestra con el de este servidor. Si ya se borró a mano, elige **Retirar del local**. Si este
servidor principal también se sustituye antes de que el anterior se haya borrado, el anterior nunca
recibe el borrado: elige **Retirar del local** en el nuevo servidor principal y bórralo desde un
terminal.

**Retirar del local** y **Quitar de la lista** no cancelan un borrado ya solicitado. Una vez retirado el servidor anterior, el servidor principal ya no acepta sus registros, ni siquiera en el último intento antes del borrado. Si el servidor retirado no recibió la confirmación de entrega de sus registros y el borrado la exigía, restablécelo desde un terminal. Si sigue en la lista como retirado, elige **Quitar de la lista**.

Si no has solicitado el borrado, puedes retirar el servidor principal anterior sin borrarlo. Elige **Retirar del local** en el menú de
su fila.

Hayas solicitado el borrado o no, si el servidor anterior no ha devuelto sus registros de facturación y horas trabajadas, marca que se ha borrado o que no se volverá
a encender nunca. Si vuelve, bórralo desde un terminal y no elijas nunca **Tomar el relevo como servidor principal** en él.

## Traspasar el local a un servidor de reserva {#hand-over}

Usa este proceso solo con un servidor de reserva que haya terminado de unirse al local.

En el servidor principal, abre **Sistema → Servidores**. Abre el menú de la fila del servidor de reserva
y elige **Traspasar el local**. Lee la explicación. Elige **Parar** para mantener el local en este
servidor, o **Traspasar el local** para detener las ventas aquí y mover la copia final. Si se te pide,
[confirma tu acceso](staff.md#account-access). Se reutiliza una confirmación reciente; si usaste un código
de recuperación, debes confirmar con el código actual del autenticador. Necesitas una cuenta con
contraseña y tener a mano esa contraseña y el código actual del autenticador, si está configurado,
para acceder en el servidor de reserva. Una llave de acceso no completa ese paso.

Si al traspasar el local el servidor de reserva indica que no tiene sitio, elige **Parar**, haz sitio en el
servidor de reserva y vuelve a traspasar el local. El servidor principal sigue vendiendo. Si falta
una clave de cifrado o es distinta, elige **Parar** y vuelve a unir el servidor de reserva antes
de traspasar el local.

Antes de detener las ventas, este servidor comprueba los datos del local. Si la comprobación rechaza
el traspaso, elige **Parar** y sigue vendiendo aquí. Conserva este servidor y sus datos. Puedes volver
a intentarlo más tarde. Si se rechaza de nuevo, mantén el local en este servidor. Para un cambio urgente, sigue el
[procedimiento de emergencia](servers.md#emergency) con una copia de seguridad que funcione.

Mantén los dos servidores conectados. La página de traspaso se abre en el servidor de reserva y sigue la
transferencia. Cuando la copia esté lista, introduce la misma cuenta de administrador y elige
**Continuar a la comprobación del reloj**. Marca **Estos datos son correctos.** y elige
**Continuar**. Espera mientras la página compara los relojes. Si el servidor de reserva no
puede comprobar su hora por internet, la página muestra antes la hora del servidor de reserva y la de
este dispositivo: comprueba que las dos son correctas (las dos se muestran en la zona horaria del local) y elige **Confirmar la hora**. Si los relojes
no coinciden, la página pregunta qué hora es la correcta: **Este dispositivo** pone la
hora del servidor de reserva con la del dispositivo que estás usando y la página sigue; después de **El
servidor** o **Las dos horas están mal**, corrige la hora de este dispositivo y vuelve a conectarte. Elige **Continuar** otra vez para iniciar el local en el servidor de reserva. Un código del autenticador dura
menos de un minuto. Si el tuyo caduca antes de que la página lo use, la página te pide revisar la contraseña y el código: introduce un código nuevo y elige
**Volver a intentarlo** para seguir. Antes de elegir **Continuar** en la comprobación del reloj,
**Editar estos datos** vuelve a la identificación. Si la página indica que el
servidor se está reiniciando, mantenla abierta hasta que aparezca **Continuar en este servidor**.
Los pagos ya registrados se conservan en la copia transferida.

Si se pierde una respuesta en la página Servidores, mantén abierto el diálogo y elige **Consultar el
progreso del traspaso**. En la página de traspaso del servidor de reserva puedes recargar para
consultar el progreso. No inicies otro traspaso. Un mensaje de espera describe el último intento;
mantén los dos servidores conectados mientras vuelven a intentarlo.
Si sigue fallando la comprobación de la copia, consulta [cómo cambiar al servidor de reserva](servers.md#emergency).

## Después del traspaso {#after-hand-over}

Usa la dirección del nuevo servidor. Si la página del servidor anterior ofrece **Progreso**, sigue el
enlace para continuar el traspaso en el de reserva. Conserva el servidor anterior y sus datos,
encendido y conectado: devuelve sus registros de facturación y horas trabajadas al nuevo servidor por sí solo y, hasta
que lleguen, no se puede volver a traspasar el local ([más información](servers.md#old-box-returns)).

En la caja, deja la pantalla abierta; seguirá al servidor principal cuando ese servidor acepte ventas.

## Cuando el local ya no funciona con un servidor {#handed-over}

Si abres la dirección de un servidor, o su caja o su panel de gestión, y ves una página titulada
**El local ya no funciona con este servidor**, ese servidor se ha retirado. No hace ventas ni envía
nada a Hacienda. Usa **Abrir el panel en el nuevo servidor principal.**, si la página lo muestra,
para ir al servidor que lleva el local.

Mientras algo te necesita, la página muestra también una línea que dice qué hacer. Mientras un
[traspaso](servers.md#hand-over) no ha terminado, puede ofrecer también **Progreso**: úsalo para terminar
el traspaso en el servidor de reserva.

Mantén este servidor encendido mientras devuelve sus registros de facturación y horas trabajadas al
servidor principal.
El envío a Hacienda continúa en el principal.

Antes de que el servidor principal borre este servidor, descarga sus datos en **Descargar los datos
de este servidor**. Introduce el correo electrónico y la contraseña de un administrador, o de una
cuenta con **Gestionar servidores**, tal como estaban la última vez que este servidor llevó el local,
y el código del autenticador si la cuenta lo usa, y elige **Descargar**. También puedes elegir
**Entrar con llave de acceso** y usar una llave de acceso que esa cuenta tuviera entonces; el archivo se
descarga enseguida.
El inicio de sesión con Google no funciona aquí. La pestaña **Facturas** del archivo lista los
registros de facturación; su primera línea dice si son solo los que el principal no tenía o todos
los que tiene este servidor. Tras un [traspaso de emergencia](servers.md#emergency), el archivo tiene
también las pestañas **Pedidos**, **Pagos y caja**, **Horas de trabajo** y **Actividad**. La primera
línea de cada pestaña dice qué lista, normalmente desde poco antes de la última venta o pedido de la copia con la que empezó el nuevo servidor principal.

Cuando alguien elige **Borrar y retirar** en el servidor principal, este servidor se borra. La página lo indica entonces, y el servidor se reinicia en breve en la primera
página de la configuración, listo para [volver a unirse como servidor de
reserva](servers.md#adding-a-spare). El borrado retira sus datos del local, incluidas las líneas de
venta y las copias de seguridad locales, que esta devolución no incluye; conserva los datos del
servidor anterior si los necesitas. Si se eligió Borrar y retirar antes
de que volvieran todos sus registros de facturación y horas trabajadas, o al servidor principal le faltan registros de
facturación u horas trabajadas que tiene este servidor, aparta sus bases de datos en lugar de borrarlas.

Si la devolución se detiene porque un registro de facturación entra en conflicto con uno del
servidor principal, sigue usando el principal y conserva los datos del servidor anterior si aún los
necesitas. La devolución no está confirmada. Cuando hayas descargado los datos de este servidor,
puedes elegir igualmente **Borrar y retirar** en el servidor principal: este servidor aparta
entonces sus bases de datos en lugar de borrarlas, incluidos los registros que no pudo devolver.

Si la página indica que el servidor principal no ha podido guardar algunas de las horas trabajadas
de este servidor, sus registros de facturación ya han llegado. Descarga los datos de este servidor
antes de que nadie elija **Borrar y retirar** en el servidor principal: tras un cambio de
emergencia, la pestaña **Horas de trabajo** del archivo lista las horas de este servidor, desde la
hora que indica su primera línea cuando indica una. Reiniciar este servidor no sirve. El borrado
aparta entonces las bases de datos de este servidor en lugar de borrarlas, así que cualquier hora
anterior también se conserva en ellas.

Tras un traspaso de emergencia, si los servidores discrepan sobre un pago de la misma factura y la devolución de datos puede terminar, el nuevo servidor conserva sus cifras. En **Intervalos del traspaso**, abre **Diferencias de pago** para comparar los registros o descargar la hoja de cálculo. Si el servidor anterior aún estaba devolviendo parte de ese pago, los importes aparecen en **Avisos**. Si ambos servidores pidieron abrir el cajón por la misma devolución en efectivo, verás las dos anotaciones, pero la devolución cuenta una sola vez.

El aviso **Dinero que no consta en este servidor** enumera lo que el servidor anterior cobró o devolvió. Si se emitió un ticket, revisa el ticket y las devoluciones. Cuenta solo lo que el cliente pagó por la cuenta, sin incluir las propinas. No vuelvas a registrar ni a cobrar ese importe, aunque este servidor aún lo muestre como pendiente de pago. Si un pago no tiene ticket y su pedido está abierto en este servidor, regístralo en **Cobrar** con **Efectivo** u **Otro datáfono**, sin volver a cobrar al cliente. Indica la propina como propina. Si el servidor anterior también devolvió parte de ese pago, registra solo lo que queda. Las devoluciones que la lista da por hechas ya están completas. No elijas **Devolver** para ellas, porque el cliente recibiría el dinero dos veces. Si este servidor ya tenía el pago, su cuenta sigue contando como pagado el dinero devuelto. La comprobación de pagos de la noche siguiente lo corrige si el pago no tiene ticket y la devolución se hizo a través de SumUp. Si puedes abrir **Pedidos** y un pedido no tiene botón, no está en este servidor.

Si la lista dice **No se sabe si se completó**, busca ese cobro o esa devolución en la cuenta de tu proveedor de tarjetas, por la hora y el importe. Si se cobró, trátalo como los demás de la lista. Si no, el cliente no ha pagado ese importe. Si la devolución se hizo, no la repitas. Si no, el cliente no ha recibido ese dinero.

Tras confirmar el borrado, la comparación conserva solo los datos del informe, sin referencias del proveedor ni los datos originales firmados por el servidor anterior. Si el servidor principal no puede confirmar la devolución de datos, el envío automático se detiene. Puedes descargar los datos en el servidor detenido.

Si la página avisa de una diferencia de reloj, comprueba los relojes de ambos servidores y manténlos
encendidos mientras se vuelve a intentar la devolución. No borres el servidor anterior.

La página usa el idioma que prefiera tu navegador entre español, inglés, catalán y valenciano. Si no reconoce ninguno, Waitron usa el inglés.

## Comprobar los intervalos del traspaso {#reconciliation}

Después de un traspaso de emergencia, abre **Intervalos del traspaso** en **Sistema** para
comprobar el período cuya actividad podría faltar. Necesitas permiso para ver informes. La lista
muestra los servidores principal anterior y nuevo, la última hora de venta o pedido en la copia, las horas
de declaración y activación, y el motivo indicado al tomar el relevo. Todas las horas usan la zona
horaria del local. **Desconocida** significa que la copia no tenía ventas ni pedidos fechados; no significa
que no falte dinero.

Ventas, el arqueo, los informes por categorías y el IVA muestran un aviso de traspaso con un enlace
a esta lista. Comprueba las fechas del traspaso antes de decidir si las cifras cubren el período que
necesitas. Pulsa **Actualizar el estado del traspaso** para comprobarlo de nuevo. El aviso se mantiene
tras recibir un inventario.

Pulsa **Actualizar intervalos** para comprobar la recepción del inventario. **Recepción del inventario
confirmada** significa que el nuevo servidor ha contabilizado todos los lotes de un inventario anunciado
por el anterior. No confirma la actividad que falte ni los importes, ni reconstruye los arqueos. Una
recepción sin confirmar necesita una devolución completa; si el servidor anterior ya dejó de enviar,
reinícialo mientras sigue restringido para que reenvíe los datos. Si la página del servidor anterior
dice que el servidor principal no ha podido guardar algunas de sus horas trabajadas, reiniciarlo no
sirve: descarga sus datos ([cómo](servers.md#handed-over)).

Debajo de los intervalos, **Facturas devueltas** muestra cada factura recibida por primera vez
con el servidor de origen, la instalación que la generó, la fecha de expedición original y los
importes registrados. Las filas de facturas muestran un tipo legible junto a su código original.
Las correcciones y las facturas anuladas aparecen por separado. **No consta** indica que ese importe no
figura en el registro. Usa el buscador para encontrar facturas devueltas, ordénalas por **Primera recepción** y usa los botones de página
para seguir leyendo; **Actualizar facturas** vuelve a la primera página.

El seguimiento empieza con esta función. No se añaden las facturas que ya estaban en una copia,
por lo que una lista vacía no es un historial completo de devoluciones anteriores. Para encontrar
una cuenta facturada en los dos servidores, usa **Cuentas de antes de un traspaso o una
restauración**, más abajo.

**Cuentas de antes de un traspaso o una restauración** muestra cada cuenta que estaba abierta o
impresa en la copia con la que arrancó este servidor, y cómo terminó. **Sin responder** indica que
la caja aún pregunta [**¿Ha pagado esta mesa?**](table-service.md#copied-bill) para ella:
respóndela en su mesa o en el Mostrador. **Dos facturas** indica que el servidor anterior cobró la cuenta y que este
servidor también emitió una factura por ella. Si los clientes pagaron en los dos servidores,
devuelve el pago de este servidor ([cómo](table-service.md#give-money-back)). Si puedes
exportar informes, **Descargar hoja de cálculo** guarda la misma lista para tu gestor.

Responde por los [pedidos en línea para recoger](table-service.md#copied-collection) en **Cuentas**.

El aviso de los informes también indica si hay facturas devueltas registradas, independientemente
de las fechas que selecciones. Sigue el enlace **Comprobar los intervalos del traspaso** del aviso;
**Facturas devueltas** está debajo de los intervalos. Comprueba las fechas de expedición originales
de las facturas. Usa las cifras que muestra cada informe; no añadas los importes de la lista a los
totales del informe.

## Este servidor no puede conectar con el servidor de reserva {#waiting}

Si al arrancar el servidor principal no puede conectar con el servidor de reserva, espera porque el otro podría haber tomado el relevo. Mientras espera, no acepta ventas ni envía registros a Hacienda.

Si **El otro servidor ha respondido** muestra una dirección y una descarga sin el formulario para tomar el relevo, este servidor no puede confirmar cuál es el principal. Puedes guardar sus datos, pero no puede tomar el relevo mientras el otro responda.

Si ves **Otro servidor principal sigue activo**, compara la hora de la última venta de este servidor con las ventas de tus cajas. Para usar este servidor, apaga el otro o desconéctalo de la red. Cuando el otro deje de responder, si este servidor ya lo había sustituido, empezará a aceptar ventas automáticamente. En caso contrario, aparecerá el formulario para tomar el relevo.

## Comprobando el servidor principal {#waiting-for-bucket}

Tras un corte de luz o un fallo, el servidor principal puede mostrar **Comprobando el servidor principal** hasta un minuto. Consulta la ubicación de la copia de seguridad y, si es un restaurante real conectado, también Waitron Cloud, para saber si otro servidor lo ha sustituido. Si alguno de los dos lo demuestra, el servidor sigue detenido y lo indica. Si alguno no da una respuesta válida, el servidor arranca pasado ese minuto y avisa por correo a los responsables. Si ya has trasladado el servicio, usa el servidor nuevo y deja apagado el anterior.

## Tomar el relevo como servidor principal {#carry-on}

Si sabes que el otro servidor está apagado, este servidor puede tomar el relevo. Abre el servidor
en su dirección `https://`, inicia sesión como administrador en **Tomar el relevo como servidor principal** y
marca las dos casillas. Este servidor sigue consultando al otro. Si comprueba que el otro ha tomado el relevo, deja de aceptar ventas. Si el otro es un servidor de reserva que ya no necesitas,
[retíralo](servers.md#remove-a-spare) cuando este servidor esté funcionando, para que deje de
esperarlo en cada inicio.

Antes de borrar el servidor que no vayas a usar, descarga sus datos para conservar una copia de las ventas. Déjalo apagado hasta que lo borres.

Si el otro servidor responde, este sigue parado. Si el servidor de reserva falla tras un [cambio de emergencia](servers.md#emergency), apágalo y vuelve a abrir la página del servidor anterior. Cuando aparezca el formulario, puedes volver a intentar tomar el relevo. Un traspaso planificado ya completado es definitivo.

Debajo del formulario, la página también ofrece **Descargar los datos de este servidor**, la misma
descarga que en [un servidor que ya no lleva el local](servers.md#handed-over).

Si la copia de seguridad confirma que otro servidor ha tomado el relevo, este servidor no puede
tomarlo. Si el otro servidor funciona, pulsa **Abrir el otro servidor**. Si ha fallado y está apagado, elige **Recuperar desde una copia de seguridad** si aparece. Vuelve a iniciar sesión y ten a mano la clave maestra. Si la confirmación llega después
de que este servidor tome el relevo, este servidor deja de aceptar ventas. Usa el nuevo servidor principal. Los servidores antiguos
pueden compartir dirección: comprueba qué servidor has abierto.

Mantén este servidor encendido y conserva sus datos mientras devuelve los registros. Puedes
restablecerlo desde un terminal, pero eso borra sus datos del local aunque la devolución se haya detenido o no haya
terminado.

Cuando un servidor pase a ser el principal, abre la página **Copia programada** en **Copias de seguridad** y comprueba que cada carpeta de copias esté en este servidor.

## Conectar con Waitron Cloud durante la configuración {#setup-cloud-sign-in}

Abre la configuración en la dirección propia del servidor, normalmente `https://waitron.local`, no en
su dirección IP. Elige
**Prepara tu restaurante** e introduce los datos del administrador. Si aparece **Iniciar sesión en
Waitron Cloud**, elige esa opción e inicia sesión o crea una cuenta. La configuración se reanuda en
el formulario del local, en la misma pestaña. El servidor conecta el local con Cloud después de que
lo guardes y se reinicie. La última página de la configuración dice si el
servidor se ha conectado; también puedes comprobarlo en **Sistema → Servicios Cloud**.

El formulario del local muestra la cuenta de Waitron Cloud con la que has iniciado sesión. Si no es
la correcta, elige **Usar otra cuenta** y vuelve a iniciar sesión. La configuración conserva los
datos del administrador.

Hasta que guardes el local, puedes volver a empezar el inicio de sesión si caduca o si cambias de
dispositivo. En otro dispositivo, abre la configuración en la misma dirección e introduce de nuevo
los datos del administrador. Al empezar de nuevo, el inicio de sesión anterior deja de funcionar.

Si tu cuenta de pruebas de Cloud tiene un solo negocio español, sin NIF ni locales, escribe el
nombre en **Nombre del local** o la calle y el número en **Dirección (línea 1)**. Elige una sugerencia,
revisa la dirección y completa los campos que falten. Si el domicilio fiscal es distinto, desactiva
**Igual que la dirección del local** y escribe también en su campo **Dirección (línea 1)**. Waitron
puede enviar a Google Maps lo que escribes en estos campos para buscar sugerencias. También puedes
escribir las direcciones a mano.

Con la sesión iniciada, puedes dejar en blanco el servidor de correo en el paso del correo y
[Cloud envía tus correos](email.md#set-up). Si no, introduce tu servidor de correo.
Si no puedes terminar de iniciar sesión, elige **Omitir** y conéctate más tarde desde **Servicios
Cloud**. Si omites este paso o importas una configuración, escribe las direcciones a mano e introduce
tu servidor de correo.

Si tu sesión de Cloud caduca o la cierras antes de que se registre el local, termina de
guardarlo. Luego abre **Sistema → Servicios Cloud**, elige **Iniciar sesión en Waitron Cloud**
y usa la misma cuenta de Cloud para terminar de registrar el local.

## Activar o desactivar el acceso remoto del personal {#remote-access}

Para abrir el panel desde fuera, inicia sesión como administrador en el servidor principal. En **Sistema → Servicios Cloud**, activa **Acceso remoto** y después **Panel fuera del restaurante**. Comprueba si el servidor puede enviar códigos de acceso por correo y elige **Activar**. Abre la dirección que aparece bajo el interruptor para iniciar sesión.

Si desactivas **Panel fuera del restaurante**, se cierran las sesiones externas y la carta en línea sigue disponible. Si desactivas **Acceso remoto**, se desactivan ambos. Cuando vuelvas a activar el acceso remoto, activa el panel por separado.

En un servidor en modo Preparación, abre **Sistema → Servicios
Cloud** y elige **Iniciar sesión en Waitron Cloud**. Usa tu cuenta de Cloud. La misma pestaña
vuelve al servidor para conectar tu local. Deja esa pestaña abierta. Si la conexión se interrumpe,
elige **Iniciar sesión en Waitron Cloud** en la misma pestaña. Si la cerraste y Waitron indica que
la solicitud anterior sigue activa, espera a que caduque antes de volver a intentarlo.

Si Waitron te pide que revises los datos de conexión, abre **Ajustes del local**.
Revisa el nombre y la dirección en **Local** y los datos fiscales en **Negocio**. Después vuelve a intentarlo.

Inicia la prueba gratuita del local en **Facturación** para usar el acceso remoto. **Servicios Cloud** te
avisa si necesitas iniciar la prueba. Después de iniciarla, elige **Actualizar estado** para
volver a comprobar la conexión.

Si se te pide al activar el acceso remoto, [confirma tu identidad](staff.md#account-access).
Desactivarlo no pide una nueva confirmación de identidad.

Si **Servicios Cloud** dice que una carta importada está sin publicar, elige
**Revisar y publicar**, después **Publicar ahora**, y vuelve a conectar. Si hay una versión
programada, cancélala antes en **Versiones programadas**. Después del paso a ventas reales, la
dirección impresa de la carta abre la versión que has publicado. Si los enlaces y códigos QR
impresos de una carta importada van a dejar de funcionar porque la has eliminado o has cambiado su
dirección, **Servicios Cloud** te avisa antes de conectar, y nombra la carta después del paso.
Para volver a usar su dirección impresa, escríbela en **Carta para clientes** de una carta publicada,
activa **En línea** y guarda. Si se pierde la respuesta al paso, elige **Comprobar conexión**.

Después de restaurar una copia, [conecta el servidor con Cloud](backup-recovery.md#after-recovery), aunque la copia se hiciera con el local conectado.

Si alguien detiene el acceso a Cloud en el servidor o elimina el local en Waitron Cloud, **Servicios Cloud** indica que el acceso ha terminado. Si indica **Este restaurante ya vende en otro servidor**, [apaga el servidor de preparación](going-live.md#switch-off). Si otro servidor ha sustituido a este, la página lo indica, y **Volver a conectar** pregunta antes, porque el otro servidor perderá su acceso a Cloud cuando este servidor quede conectado. Cuando aparece **Volver a conectar** en el servidor principal, esa opción pide a Waitron Cloud el mismo local. Elige **Abrir Cloud** y pide al propietario de Cloud que apruebe allí la solicitud. De vuelta en el servidor, elige **Comprobar conexión** y después **Conectar este local**. Si la página indica entonces que el local pertenece a un negocio distinto del elegido, el propietario de Cloud puede volver a abrir la misma solicitud y elegir el negocio correcto. En cambio, **Volver a conectar** añade el local a Waitron Cloud como un local nuevo, y los códigos QR ya impresos no abrirán su carta. Si el código ha caducado, elige antes **Empezar de nuevo**. Si el acceso remoto está desactivado, activa **Acceso remoto**. En un servidor en modo Demostración o Preparación, **Volver a conectar** añade el local a Waitron Cloud como un local nuevo. Si después aparece **Iniciar sesión en Waitron Cloud**, elige esa opción para terminar.

Si **Servicios Cloud** indica **La demo de Cloud ha caducado**, puedes seguir usando la demo en el servidor.

Si Cloud indica que otro servidor tomó el control y este no pudo confirmarlo, comprueba qué servidor está prestando servicio antes de volver a conectar.

Mantén **Acceso remoto** activado si tus clientes usan la carta en línea. Si lo desactivas,
dejarán de poder hacer pedidos desde la carta y los códigos QR impresos ya no la abrirán.
Si has abierto el panel desde fuera, también se cerrará aquí. Ten a mano la dirección
local del servidor.

En el servidor principal, abre **Sistema → Servicios Cloud**, desactiva **Acceso remoto**
y confirma con **Desactivar**. Elige **Cancelar** para mantenerlo activado.
Los demás servicios de Cloud siguen conectados.

El interruptor **Acceso remoto** muestra la opción que has guardado. Si un cambio falla, revisa la opción guardada y elige **Actualizar estado** para volver a intentar la conexión. **Más → Detener el acceso a Cloud** es la opción aparte
que detiene todos los servicios de Cloud.

Si durante cinco minutos el servidor detecta que es posible que los clientes no puedan abrir tu carta en línea, la campana te avisa e **Ir a Servicios Cloud** abre esta página.

## Enviar informes automáticos de errores {#error-reports}

El envío automático de informes de errores está activado de forma predeterminada, salvo en la demo.
Puedes desactivarlo en **Revisar y configurar** durante la configuración o en
**Sistema → Servicios Cloud**. Al conectarse por primera vez a Cloud, el servidor
también puede enviar errores anteriores. Si desactivas el envío antes de conectar,
no envía ninguno. Al restaurar una copia de seguridad, vuelve la opción guardada en esa copia.
En **Servicios Cloud**, abre **Más** si el servidor está conectado. Elige **Qué se envía** junto a **Informes automáticos de errores**
para ver qué comparte el servidor y, si está disponible, un ejemplo de informe.
La lista `logs` del ejemplo siempre está vacía: los
informes automáticos de errores no llevan líneas de registro.

Cuando se conecta a Waitron Cloud, el servidor envía los códigos de error, sus
orígenes, la versión de Waitron, las fechas y los recuentos de incidencias bajo
el registro de este servidor en Cloud. Si se repite la misma incidencia abierta,
cuenta una sola vez. El servidor guarda los informes mientras no pueda conectar
con Cloud. Elige **Desactivar** para descartar los que
queden pendientes de envío.

El servidor también informa cuando Waitron no arranca. Este informe contiene los mismos datos y,
si el error es desconocido, puede incluir el nombre de la función de Waitron donde se detuvo. Se
desactiva con la misma opción.

## Aprobar la recuperación del propietario de Cloud {#cloud-owner-recovery}

Si estás recuperando una cuenta propietaria de Cloud, verifica primero tu correo en la página de recuperación de Cloud.
En el local, abre **Sistema → Servicios Cloud** en el servidor principal vinculado y elige **Más → Recuperar una cuenta propietaria de Cloud**.
Debe haber iniciado sesión un administrador del servidor; usa **Entrar como administrador** si se te pide.

Comprueba el correo y la cuenta. **Aprobar recuperación** te permite terminar en la misma
página de recuperación de Cloud y configurar de nuevo el inicio de sesión. **Rechazar recuperación** termina esa solicitud
de forma permanente. **Cancelar** no envía ninguna decisión. Cuando se registre la aprobación, vuelve a la misma página de Cloud para terminar.

## Consultar el arranque de emergencia en Cloud {#cloud-emergency}

Abre **Sistema → Servicios Cloud** en el servidor principal y selecciona **Arranque de emergencia
en Cloud**. La ventana indica si Cloud informa de que el arranque de emergencia está disponible,
muestra la **Dirección de Cloud** del local y cuándo se consultaron los datos por última vez. Si
Cloud no ofrece el arranque de emergencia, la fila no aparece.

Si el arranque está desactivado, el plan Conectado no está activo o falta un método de pago,
elige **Más → Abrir la cuenta de Cloud** para corregirlo. **Cloud aún no puede iniciar este local** indica que el
alojamiento no está disponible para este local. Los datos anteriores se indican como tales. El
precio diario es aproximado y no incluye IVA.

Con permiso para gestionar el servidor, la ventana también muestra los usuarios autorizados y los
que todavía tienen que configurar la verificación en dos pasos en su perfil. La ventana no inicia
el local.

Si el servidor principal deja de responder, mantén la caja abierta. Cuando la pantalla roja ofrezca **Iniciar el local en la nube**, elige la opción para ver un código QR de la dirección de Cloud. Escanéalo con el móvil o elige **Abrir aquí** para salir de la caja y abrir la dirección en este navegador. **Cerrar** vuelve a la caja.

Ten a mano la clave maestra (en el paquete de recuperación), tu contraseña de Waitron y un código del autenticador o de recuperación. Las llaves de acceso no funcionan allí. La opción permanece oculta hasta que Cloud habilite el alojamiento de emergencia para tu local.

Cuando el arranque de emergencia en Cloud está disponible, la primera página del paquete de recuperación también lleva un código QR de la dirección de Cloud, con la dirección impresa debajo. Guarda el paquete bajo llave fuera del servidor. Si **Copias de seguridad** indica que un paquete no tiene el código QR de Waitron Cloud, [imprime un paquete nuevo](backups.md#recovery-pack) antes de necesitarlo. **Imprimir el paquete de recuperación** en la ventana de Cloud abre **Copias de seguridad**.

En la copia bloqueada, entra con tu correo de Waitron, contraseña y código del autenticador, o elige **Usar un código de recuperación**. Al entrar, comprueba tu nombre, la hora de cierre de la copia y cuándo fue el último contacto de Cloud con el servidor anterior. Si el estado de Cloud no está disponible, elige **Reintentar**. Esta página aún no ofrece la declaración ni inicia el local.
