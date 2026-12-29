# Facturas

Cuando Hacienda pida ver las facturas del local, muéstralas desde **Facturas** en **Ventas e impuestos**.

## Mostrar las facturas tú mismo {#show-invoices}

Abre **Facturas** con tu propio acceso. Necesitas un rol de acceso que incluya
**Ver facturas para Hacienda**. En el local funciona sin internet.

La lista se abre con **Emisión: Este mes**. Abre ese filtro para elegir **Mes pasado** o
**Desde / Hasta** e introducir ambas fechas de emisión. Usa **Buscar** para encontrar una factura
por su número, el nombre del cliente o su NIF.

Abre **Filtros** para acotar la lista por **Importe**, **Tipo de IVA**, **Tipo de factura** u
**Operación**. El importe puede coincidir con el total, la base o la cuota de IVA. Usa
**Operación** para filtrar por la fecha de la venta. En **Desde / Hasta** puedes indicar solo una
de las dos fechas de operación. Elige **Cualquier fecha** para quitar ese filtro. **Borrar todo**
quita las opciones del panel y conserva las fechas de emisión y la búsqueda.

En **Emitida**, ves cuándo se emitió la factura en la zona horaria del local, por ejemplo
**Hoy 21:30**. Una factura anulada sigue en la lista, marcada con la fecha de anulación,
como **Ayer**.

Elige la fila de una factura o su flecha › para ver sus páginas. Haz clic con Ctrl (Cmd en Mac) para abrir la vista
previa en otra pestaña. Puedes copiar esa dirección para abrir la misma factura más tarde. Elige
**Descargar PDF** para guardar una copia o **Imprimir…** si la ventana ofrece esa opción. Una
factura emitida a partir de un ticket muestra el número de ese ticket. Si la lista termina con
**Mostrar más facturas**, elígelo para ver el resto.

Para entregar un mes entero, elige **Descargar** encima de la lista. El botón indica el mes de la primera fecha del
intervalo de **Emisión**. El servidor prepara un archivo con una copia de cada factura emitida
ese mes y una hoja de cálculo con esas facturas. El archivo se descargará
automáticamente cuando esté listo. Mientras tanto puedes usar otras páginas del panel, pero déjalo
abierto. Si la descarga no empieza, un aviso te la ofrece. El archivo queda entonces en el servidor
durante una hora.

Si el servidor no puede preparar el archivo, verás el motivo bajo el enlace a la guía en Facturas.
Si desplazas la página hasta ocultar el motivo o abres otra página, lo verás en un aviso flotante.

## Dar a un inspector su propio acceso {#inspector-sign-in}

Un inspector puede tener su propio acceso cuando el correo del servidor está configurado
([Correo](email.md#set-up)), porque su primera contraseña le llega por correo.

- En **Roles de acceso**, crea un rol que tenga solo **Ver facturas para Hacienda**. Con solo
  ese rol, el inspector ve **Facturas** y su propia **Configuración de la cuenta**, y nada más.
- En **Usuarios**, añade al inspector con su correo y ese rol. Waitron le envía una invitación
  por correo; consulta [Acceso a la cuenta](staff.md#account-access).
- Puede entrar en el local o, con [Acceso remoto y Panel fuera del restaurante](servers.md#remote-access) activados, desde fuera.
- Puede elegir **Descargar** encima de la lista para preparar las facturas de un mes, cada una
  como copia, con una hoja de cálculo de ellas. El archivo se descargará automáticamente
  cuando esté listo.
- Cuando termine la visita, deshabilita su cuenta en **Usuarios**.

## Modelo 303 y correcciones {#vat-return}

**Modelo 303 (IVA)** en **Ventas e impuestos** prepara el fichero que subes a la AEAT para un mes o un
trimestre. Elige **Ejercicio**, **Periodo** y **Tipo de declaración** y después
**Descargar fichero**. Desde aquí no se envía nada a la AEAT.

La parte de ventas del fichero cuenta el IVA que corresponde al periodo y se registró hasta su
último día, así que una rectificación, una anulación o un ticket tardío registrados después de
terminar el periodo nunca cambian sus ventas. Aparecen en cambio en las correcciones del periodo en
que se registraron.

Antes de presentarlo, elige también **Descargar correcciones (XLSX)** para el mismo periodo y
entrega ambos a tu asesor. Sus dos primeras hojas recogen lo que se registró en el periodo para
periodos anteriores:

- **Resumen**: base imponible e IVA de cada periodo anterior, tipo de IVA y si es una reducción o
  un aumento.
- **Correcciones**: una línea por factura, tipo de corrección y tipo de IVA, con la fecha en que se hizo, su tipo
  (**Rectificativo**, **Anulación**, **Fecha trasladada (salida)**,
  **Fecha trasladada (entrada)** o **Emitida después del periodo de su venta**), su número de
  factura, la factura que corrige y el periodo al que corresponde.

Su hoja **Invitaciones** recoge cada invitación y cada descuento hasta cero en las cuentas abiertas
en el periodo, una fila por plato o por toda la cuenta, con su **Número de factura**,
**Precio de carta (EUR)** y **Coste estimado (EUR)**. Una fila cuenta solo lo que sigue en una
cuenta, así que un plato quitado de la cuenta no aparece. El coste estimado es el precio de carta
sin IVA menos el margen estimado del departamento, y queda en blanco si el departamento no tiene.

La hoja **Tipos de IVA erróneos** recoge las ventas para llevar cobradas con un tipo que después
[se registró como erróneo](products.md#vat), con el IVA que falta o que se pagó de más en cada una.

Pon el margen de un departamento en **Departamentos**: abre el departamento y rellena
**Margen estimado** en su pestaña **Datos**. Lo que queda del precio sin IVA tras descontar los
ingredientes y la preparación, incluido el tiempo del personal. Sirve para valorar lo que das gratis.
El libro usa los márgenes guardados cuando lo descargas, así que cambiar uno también cambia las
estimaciones de periodos anteriores.
