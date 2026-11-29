# Paquete C: las dos acciones que hace una persona (decisiones 14 y 24)

**Fecha:** 29 nov 2026 · **Aprobado por Enric:** 29 nov 2026, «con las recomendaciones» de
`docs/ads/INVESTIGACION-GOOGLE-ADS.md` §13.1 (paquete C) · **La herramienta no hace nada de esto**: cambian accesos de cuentas
reales o dan datos de clientes a un tercero, y eso lo hace una persona.

Las otras tres decisiones del paquete C sí están construidas (rama `feature/ads-escritura`, diseño en
`docs/ads/DISENO-TECNICO-ADS.md`, «Paso escritura»): negativas con un clic (9), pausa de emergencia por página caída (10a) y
el script de tope de gasto de la MCC (10b, que también instala una persona: `docs/ads/SCRIPT-TOPE-GASTO.md`).

---

## Decisión 14 · Buzón de avisos de la agencia en cada cuenta (MED-14)

**Para qué.** Google avisa por correo de un pago rechazado, de una verificación del anunciante con fecha límite, de una
suspensión o de anuncios rechazados. Es lo **único** que avisa *antes* del corte (la API no tiene un recurso de «alertas de
cuenta») y lo único en las cuentas que pagan con tarjeta. Hoy esos correos llegan al dueño de cada cuenta, no a la agencia.

**Límite aprobado.** Sí, **con el permiso del cliente donde la cuenta sea suya**, y con el **acceso mínimo** que permita recibir
avisos.

### Pasos (Enric o quien él diga)

1. **Elegir el buzón.** Uno de la agencia que no sea de una persona (por ejemplo `avisos-ads@kijutech.com`), con doble
   factor y llave de acceso, guardado como el resto de accesos de la agencia (nunca en la herramienta).
2. **Inventario.** En la hoja del inventario del paquete A, columna nueva «buzón de avisos»: para cada cuenta, quién es el
   dueño (agencia o cliente) y si ya hay permiso.
3. **Permiso del cliente** (solo en cuentas que son del cliente). Un mensaje corto que envía la persona que habla con ese
   cliente, por ejemplo: «Vamos a añadir a tu cuenta de Google Ads un usuario de la agencia de solo lectura para recibir los
   avisos de Google (pago rechazado, verificaciones) y poder avisarte antes de que se paren los anuncios. No puede cambiar
   nada. ¿Nos das el visto bueno?». Se guarda la respuesta en la ficha del cliente (Memoria del cliente).
4. **Alta del usuario en la cuenta** (Google Ads → Administrador → Acceso y seguridad → «+»): el buzón con el **nivel de
   acceso más bajo que reciba notificaciones** [por comprobar en la cuenta: «Solo lectura» suele bastar; «Facturación» solo
   si la cuenta paga con factura y se quieren los avisos de pago]. Nunca «Administrador».
5. **Preferencias de notificación** del buzón en cada cuenta (Google Ads → icono de usuario → Preferencias → Notificaciones):
   activar facturación, políticas y verificación; el resto, apagado (evita ruido).
6. **Conexión con la herramienta** (paso posterior, no ahora): el agente de correo que ya existe leerá ese buzón y clasificará
   los correos de Google **con reglas** (remitente y asunto son fijos; Haiku solo para el que no encaje), y MED-00 vigilará
   que el buzón recibe algo (si una cuenta lleva 60 días sin ningún correo, quizá el alta se perdió).
7. **Baja.** Cuando un cliente se va, quitar el buzón de su cuenta el mismo día que se quita el resto de accesos.

**Comprobar que funciona.** En una cuenta de la agencia, provocar un aviso inocuo (por ejemplo, un anuncio de prueba que
Google rechace) y ver que llega al buzón.

---

## Decisión 24 · TrueClicks en paralelo cuatro semanas (vara de medir)

**Para qué.** Saber con datos si nuestro catálogo encuentra lo que encuentra una herramienta del mercado, antes y con menos
ruido (investigación §10.4). Si TrueClicks encuentra lo mismo antes y gratis, esa parte no se sigue construyendo.

**Límite aprobado.** Sí, **si los contratos permiten dar acceso a un tercero** y **la inversión total cabe en su tramo
gratuito**. **Cuatro semanas en paralelo al cerrar el paso 5**, con tabla de resultados; después se retira o se justifica.
Dar el acceso es entregar datos de clientes a un proveedor nuevo, que pasa a ser subencargado: por eso va con la consulta
legal del paquete D (decisión 20) si está a tiempo.

### Antes de empezar (Enric)

1. **Contratos.** Revisar (o preguntar en la consulta legal única, decisión 20) que el contrato con cada cliente permite
   dar acceso de lectura a un tercero como subencargado. Las cuentas en las que no, se quedan fuera de la prueba.
2. **Tramo gratuito.** Sumar la inversión mensual de las cuentas que entran y compararla con el límite del plan gratuito
   de TrueClicks [precio y límite por comprobar en su web el día del alta: la investigación los da como no verificados].
   Si no cabe, elegir un subconjunto representativo (por ejemplo 8-10 cuentas de niveles A y B) en vez de contratar.
3. **Fecha.** Empieza el día que se cierre el paso 5 del módulo (el orden de construcción de §13.2), no antes: así se compara
   con la herramienta completa.

### Durante las cuatro semanas

1. **Alta** con un usuario de la agencia (el mismo criterio que el buzón: no de una persona, con doble factor). Acceso de
   **solo lectura** a la MCC o a las cuentas elegidas. Nada de «aplicar con un clic» desde TrueClicks: es vara de medir, no
   otra bandeja para Eury.
2. **Quién lo mira:** Enric (o el agente, cuando lo haya), una vez por semana. Eury no trabaja desde TrueClicks.
3. **Tabla de resultados** (una hoja; una fila por hallazgo de cualquiera de las dos herramientas):

   | Semana | Cuenta | Qué encontró | TrueClicks (fecha) | Kijutech (fecha) | ¿Era real? | ¿Importaba? (euros o leads en juego) | Notas |
   |---|---|---|---|---|---|---|---|

   Al final: cuántos hallazgos reales encontró solo cada una, cuántos las dos y con cuánto retraso, y cuántos falsos.
4. **Datos:** no exportar nada de TrueClicks a la herramienta ni al revés.

### Al terminar

- **Retirar** el acceso de TrueClicks a todas las cuentas (y borrar la cuenta de TrueClicks si no se sigue), o
- **justificar** por escrito por qué se queda (qué encuentra que nosotros no) y anotarlo como servicio contratado.

Apuntarlo en `docs/PENDIENTES-ENRIC.md` cuando llegue la fecha.
