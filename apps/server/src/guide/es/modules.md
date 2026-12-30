# Módulos

## Configurar un proveedor de tarjeta {#set-up}

Abre **Módulos** en Sistema para configurar un proveedor de tarjetas.

Selecciona la fila del proveedor o su flecha ›. Si la fila tiene un menú, también puedes elegir **Configurar**. Introduce sus credenciales y pulsa **Guardar**.
Usa **Cancelar** para descartar los cambios. Para conservar tu sitio en la lista, abre el enlace del
proveedor en otra pestaña. También puedes copiarlo desde la fila o desde la opción **Configurar**.
El estado de cada lector está en [Lectores de tarjetas](card-readers.md#offline-unknown). Para revisar pagos pendientes, abre
**Comprobar pagos con tarjeta** en **Ventas e impuestos**.

Los filtros **Habilitado**, **Deshabilitado** y **Todos** muestran el estado de un módulo por separado
de su configuración. **Añadir un módulo** muestra los módulos deshabilitados en la misma lista.
Elige **Todas las categorías** para ver todos los módulos opcionales.

## Ofrecer propinas {#payment-settings}

Si configuras el local desde cero con Pagos activado, las propinas están activadas. Esto incluye
la demo. Para cambiar el ajuste, abre **Ajustes del local → Local** y busca **Pagos**. Cambia
**Ofrecer propina en la caja** y pulsa **Guardar**. Con las propinas activadas, introduce hasta
tres porcentajes en **Propinas sugeridas**. Los valores iniciales son 5 %, 10 % y 15 %. Deja casillas
vacías para ofrecer menos e introduce al menos un porcentaje. El cliente también puede elegir
**Otro importe**. Al desactivar las propinas, se guardan los porcentajes para la próxima vez.

Tras el primer fichaje, elige **Quién recibe las propinas** aunque hayas desactivado la oferta
de propinas. Si tienes varios departamentos, abre cada uno por separado. Elige **Cada camarero,
las suyas** o **Se reparten**. Para repartirlas, elige **Por horas** o **A partes iguales**.
En ambos casos, selecciona **Quién participa**. Mientras no cambies la lista ni el reparto, puedes corregir solo la fecha de inicio.
Cuando cambias la lista o el reparto, **Se aplica desde** muestra el día de negocio
actual. Puedes elegir un día anterior. Solo los cambios se aplican desde ese día. Pulsa **Guardar**.

## Desconectar un proveedor de tarjetas {#disconnect-provider}

Para quitar las credenciales guardadas de un proveedor, elige **Desconectar** en el menú de su
fila en Módulos y después **¿Desconectar este proveedor?** para confirmar. Antes, elimina sus lectores en
[Lectores de tarjetas](card-readers.md#remove): un proveedor con lectores activados no se puede desconectar.

## Activar o desactivar un proveedor de tarjetas {#provider-state}

Como administrador, elige **Desactivar** en el menú de la fila del proveedor y confirma.
Antes, elimina sus lectores en [Lectores de tarjetas](card-readers.md#remove). Si quedan lectores activados,
el aviso los nombra y te ofrece un enlace a esa página. Al desactivarlo, conservas sus credenciales
para pagos anteriores y reembolsos.

Para volver a añadir lectores, selecciona **Deshabilitado** o **Todos**, luego elige **Activar** y confirma. **Configurado** indica si sus
credenciales están guardadas; es independiente de **Habilitado**.

## Activar o desactivar Reservas {#bookings-state}

Como administrador, elige **Desactivar** o **Activar** en el menú de la fila de Reservas y confirma.
**Pendiente de reinicio** indica que el cambio está guardado. Abre **Estado del servidor → Servidor** en Sistema y elige **Reiniciar el servidor**
cuando puedas pausar el servicio. Las cajas se reconectan; comprueba y repite cualquier envío a la estación interrumpido por el reinicio.
Las reservas guardadas permanecen en este servidor cuando Reservas está desactivado.

Si el servidor principal falla repetidamente al arrancar, su página puede ofrecer **Arrancar sin reservas**.
Abre la página en la dirección segura, elígelo, introduce la contraseña de un administrador activo y elige
**Desactivar Reservas y volver a arrancar**, o **Parar** para dejarlo sin cambios.
Un administrador sin contraseña no puede usar esa acción de recuperación.

## Registrar el pago de una reserva {#booking-payment-record}

Cuando una empresa paga su reserva antes del día, registra el pago en la
reserva. Waitron emite en ese momento el ticket o la factura completa a la empresa y lo imprime o lo
envía por correo, según elijas. La noche de la reserva el personal añade el pago a la cuenta de
la mesa en lugar de volver a cobrarlo
([Usar el pago de una reserva en una cuenta](table-service.md#booking-payment)). Necesitas **Gestionar
reservas**, que los encargados tienen por defecto.

En **Reservas**, busca la reserva y elige **Registrar un pago…** (en el menú de la fila en el
móvil). Puedes registrar un pago mientras la reserva tenga el estado **Reservada**. Introduce el **Importe** y, en **Recibido el**, el día
en que recibiste el dinero, que no puede ser posterior a hoy.

En **Método de pago**, elige **Efectivo** y el cajón en el que guardaste el efectivo. Waitron lo abre si recibiste el pago hoy. Para una transferencia o si guardaste el efectivo en otro sitio, elige **Fuera de Waitron**. El recuento de caja no cambia. Puedes añadir la referencia de la transferencia en **Nota**. El dinero cobrado con un datáfono independiente se registra como **Fuera de Waitron**.

Elige **Imprimir ticket** y una **Impresora de tickets**, o **Enviar por correo** e introduce la
dirección. La lista se abre con la impresora del propio local, si hay una elegida
([Impresoras del local](printers.md#venue-printers)). Para una factura completa, elige **Factura
completa en su lugar**, introduce el nombre, el NIF, la dirección y el país de la empresa, y elige
**Imprimir factura** o **Enviar factura**. Después elige **Registrar pago**.

Si el ticket no se puede imprimir ni enviar por correo, puedes registrar el pago igualmente, y el
panel muestra un aviso para su ticket
([Imprimir desde Pedidos del panel](table-service.md#dashboard-documents)). **Factura completa en su
lugar** solo aparece cuando la factura se puede imprimir o enviar por correo.

El ticket o la factura lleva la fecha del día en que lo registras y una sola línea con la fecha de
la reserva y el número de comensales, al tipo de IVA de consumo en el local del día en que llegó el
dinero. Si el dinero llegó un día anterior, el registro que se envía a la Agencia Tributaria indica
ese día como fecha de la operación. Si la reserva cambia de fecha después, la línea conserva la que
tenía cuando registraste el pago. Se rechaza un ticket por encima del
límite de factura simplificada, y no se registra nada mientras el servidor espera a que se confirme
su hora.

La reserva muestra cada **Pago a cuenta** con su número de factura, su importe, su método de pago y su fecha y, cuando ya
no está pendiente, qué pasó con él: se queda en el restaurante, se devolvió desde un cajón o fuera de Waitron, o se usó en
una cuenta, con la parte devuelta desde allí, por ejemplo **8,00 € devueltos en efectivo** o
**8,00 € devueltos fuera de Waitron**. Si tienes acceso a
**Facturas**, pulsa el número para ver el documento sobre la lista de su fecha de emisión. Puedes
abrirlo en otra pestaña para seguir en **Reservas**.

Elige **Enviar por correo** para enviar el ticket o la factura a la dirección que indiques. En el
móvil, elige el documento por su número en el menú de la fila.
Si falta el correo de contacto y puedes cambiar los ajustes del local, elige **Ir a Recibos** para añadirlo.

Si la comprobación diaria detecta una devolución a la tarjeta, la reserva la muestra por separado. Solo puedes quedarte con el saldo o devolverlo. Si ya se devolvió todo, puedes cancelar la reserva o marcarla como no presentada sin elegir qué hacer con el pago.

En una reserva **Completada**, **Cancelada** o **No presentada**, elige **Emitir ticket corregido…** o **Emitir factura corregida…** para un pago devuelto íntegramente a la tarjeta. Así corriges el documento sin devolver más dinero. En el móvil, abre el menú de la fila de la reserva. Necesitas **Gestionar reservas** y **Emitir tickets y facturas rectificativos**.

Cuando aún queda dinero por conservar o devolver en una reserva, **No presentada** y
**Cancelar** abren cada uno un diálogo que dice cuánto pagó el cliente. Elige **Quedarse con** el
importe para conservar el dinero, o **Devolver…** para elegir de dónde sale el dinero. En los dos casos, Waitron rectifica a cero el ticket o la factura del pago. **Volver** en el diálogo lo cierra y deja la reserva como estaba. En el móvil,
**Cancelar** es **Cancelar reserva**, en el menú de la fila de la reserva.

En esa reserva, **No presentada** y **Cancelar** necesitan el permiso **Emitir tickets y facturas
rectificativos** además de **Gestionar reservas**. Sin ellos, el diálogo lo indica y mantiene sus
opciones: elige una de nuevo para que inicie sesión alguien que los tenga, y Waitron aplica esa
opción.

Si una devolución a la tarjeta indica **Sin respuesta aún**, elige **Comprobar de nuevo** en ese pago. Si las devoluciones en curso cubren todo el saldo, **Cancelar** o **No presentada** libera la mesa sin repetir la devolución. Si la devolución es parcial, espera la respuesta antes de decidir qué hacer con el saldo.

Un pago pendiente tiene **Devolver…**, sea cual sea el estado de la reserva. En el móvil, está en
el menú de la fila de la reserva, por ejemplo **Devolver el pago a cuenta de 40,00 €…**. Abre un diálogo que dice
cuánto devolver al cliente. Devuelves todo lo que queda. Waitron rectifica a cero el ticket o la factura del pago. **Devolver…** necesita **Gestionar reservas** y **Emitir tickets y facturas rectificativos**.

Para ambas devoluciones también necesitas **Dar devoluciones en efectivo**. Comprueba el método antes de confirmar.
Elige **Efectivo** y el cajón del que sacas el dinero. Si ya lo devolviste por otro medio,
elige **Fuera de Waitron**. Puedes añadir una referencia en **Nota**.

Para devolver a la tarjeta original un pago cobrado en el lector de Waitron, elige la tarjeta. Si hay varios pagos pendientes, usa **Devolver…** en cada uno. El ticket o la factura se rectifica cuando la compañía de la tarjeta confirma la devolución. **Comprobar de nuevo** también necesita **Dar devoluciones en efectivo**; en el móvil, está en el menú de la fila de la reserva.

El ticket o la factura corregidos se envían por correo a la dirección a la que se envió el
original. Si el original no se envió por correo, se imprimen en la impresora de tickets del local (un ticket)
o en la de facturas (una factura completa) ([Impresoras del local](printers.md#venue-printers)). Si no se pueden
enviar por correo ni imprimir así, no se envían: el panel muestra un aviso, y están en **Cuentas** en la caja, donde puedes imprimirlos o enviarlos por correo
([Cuentas](table-service.md#find-a-bill)).

En **Descargar para tu gestor (XLSX)** en **Ventas y recaudación**, la fila de la propia corrección,
no la del original, muestra el dinero que te quedas, sin su IVA, en **Retenido como indemnización
(EUR)**, ese IVA en **IVA que el cliente podría reclamar (EUR)**, o el dinero que devolviste en
**Devuelto al cliente (EUR)**.

Cuando una cuenta usa el pago de una reserva **Reservada** o **Sentada**, y ningún otro pago
de la reserva sigue pendiente, la reserva pasa a **Completada** por sí sola.

## Activar o desactivar Pagos o Normativa laboral española {#module-state}

Como administrador, elige **Desactivar** o **Activar** en el menú de la fila del módulo y confirma.
**Pendiente de reinicio** indica que tu elección está guardada. Abre **Estado del servidor → Servidor** en Sistema
y elige **Reiniciar el servidor** cuando puedas pausar el servicio. Comprueba y repite cualquier envío a la estación interrumpido por el reinicio.

Antes de desactivar Pagos, desactiva todos los proveedores de tarjeta; elimina sus lectores primero.
Tras reiniciar, puedes seguir cobrando en efectivo y registrando tarjetas cobradas en un datáfono independiente.
Los pagos anteriores, reembolsos y comprobaciones de pagos siguen disponibles. Para volver a añadir lectores,
activa Pagos, reinicia y activa el proveedor.

Con Normativa laboral española desactivada, puedes seguir planificando turnos y registrando la jornada.
Las comprobaciones de normativa española y la exportación española del registro horario no están disponibles
hasta que actives el módulo y reinicies.
La descarga de tus datos personales conserva tus fichajes en `clock-entries.json`; omite los archivos
`time-record.pdf` y `time-record.xlsx` en formato español mientras el módulo está desactivado.

## Revisar devoluciones de pedidos abandonados {#abandoned-refunds}

Si un cliente se marcha después de un cobro de SumUp, abre **Comprobar pagos con tarjeta** en **Ventas e impuestos** y revisa **Devoluciones de pedidos abandonados**.
Waitron intenta una devolución completa cuando SumUp identifica el pago como tuyo, el importe coincide y no existe ninguna devolución.
Un pago cobrado en el lector fuera de Waitron queda para que lo revises.

**Devolución confirmada** significa que SumUp indica que se ha devuelto todo el importe. Si no está confirmada, usa su fecha de cobro, referencia e importe para comprobarlo en SumUp antes de devolverlo allí para no devolver el dinero dos veces.
Revisa esta lista aunque siga abierta una advertencia anterior en Alertas.

## Resolver un pago con tarjeta retenido {#resolve-held-payment}

En **Ventas e impuestos**, abre **Comprobar pagos con tarjeta** y busca el pago en **Retenidos: liquidados por otro importe**.
Usa el número de pedido y el nombre de la cuenta para encontrar el pago. Si el pedido a mesa está pagado y ya se ha entregado o se ha retirado su mesa, busca el lugar registrado.
Comprueba cuánto se cobró al cliente y qué importe conservas en el panel de tu proveedor de tarjetas.

- **Devuelto.** Devuelve el importe retenido desde el panel del proveedor y confirma allí la devolución.
- **Añadido a una cuenta.** Vuelve a registrar los platos en una cuenta nueva. Usa una caja cuyo
  perfil permita anotar cobros en un datáfono aparte. Para registrar el cobro existente, elige
  **Tarjeta** u **Otro datáfono**. Elige **Cobrado fuera de Waitron** si aparece.
  Aplica el importe que el proveedor confirma que conservas, hasta cubrir lo que se debe.
  Deja pendiente cualquier saldo restante o cóbralo por separado. Consulta al proveedor sobre
  cualquier exceso antes de registrar el resultado. No vuelvas a cobrar la tarjeta.

En el pago retenido, elige **Registrar resultado** y selecciona lo que hiciste. Añade una nota
si te resulta útil, introduce tu PIN de encargado y pulsa **Registrar**.
