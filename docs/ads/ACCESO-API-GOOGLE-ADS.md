# Acceso a la API de Google Ads: nivel y límites

**Actualizado:** 2026-12-01

## Nivel actual: Explorer (aprobado el 1 dic 2026)

Google aprobó el nivel **Explorer** para el proyecto de Google Cloud **672370193644**, el del cliente OAuth de «Conectar con Google». Lo dice el correo de Google del 1 dic 2026 que reenvió Enric. Lo que dice ese correo:

- **Gratis**, pero limitado a **2.880 operaciones al día** con cuentas reales.
- Además, **15.000 operaciones al día** con cuentas de prueba.
- Algunas funciones de la API están restringidas en este nivel. Según la investigación, entre ellas el planificador de palabras clave y la gestión de usuarios y facturación.
- Para más cupo o para todas las funciones hay que pedir el nivel **Basic**: 15.000 operaciones al día, y exige verificar la marca del proyecto.
- Todo uso tiene que cumplir los términos y condiciones de la API de Google Ads.

Antes de esta aprobación, el proyecto estaba en el **nivel de prueba**. Ese nivel solo deja leer cuentas de prueba. Seguramente por eso la primera conexión de Enric (1 dic, por la mañana) solo mostraba números de cuenta, sin nombres ni subcuentas de las MCC.

## Cómo lo vigila la herramienta (ya existe)

- **Tope propio de operaciones al día:** Ajustes de Google Ads → General. Por defecto son 2.500, por debajo de las 2.880 de Explorer.
- **Prioridad cuando el cupo aprieta:** lo de fondo para al 60 % del tope y lo diario al 85 %; la vigilancia puede llegar al 100 %.
- **Dónde se ve el gasto:**
  - Ajustes → «Cupo de operaciones de hoy»: lo gastado por clase y tipo de trabajo, lo aplazado, la previsión y una tabla de los últimos días.
  - Hoy (vista Técnico, solo administración): la tarjeta «Cupo de la API hoy».
- **Cuándo se reinicia:** el día del cupo acaba a medianoche de la hora del Pacífico, que son las 09:00 en Madrid (las 08:00 con el horario de verano de EE. UU.).
- **Si Google corta por cupo** (código `RESOURCE_EXHAUSTED`), la herramienta lo traduce como «cupo diario agotado» y sigue al reiniciarse. Lo que no cabe se aplaza solo.
- **Antes de seguir una cuenta más**, la pantalla avisa de cuántas operaciones costará hoy y cuántas quedan.

## Pendiente

- **Pedir Basic** antes de seguir muchas cuentas o de activar comprobaciones cada hora: con Explorer no caben (investigación, R2-6.6).
- Cuando se apruebe Basic, **subir el tope propio** en Ajustes (máximo 15.000).
