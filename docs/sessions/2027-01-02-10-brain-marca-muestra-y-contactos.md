# Páginas de muestra, contactos y páginas de compra
**Fecha:** 2027-01-02  
**Rama:** feature/marca-s-imagenes-rotas  
**Commit:** 1a3d35b9  

Encargo BRAIN-MARCA. Base: 87639670 (tanda R). Construye Opus 5.6. Sale de trabajar como Jesús las tareas de enero de muynoni.com.

## Qué se construyó
- `lib/core/muestra.ts`: reconoce una página de ejemplo sin terminar (texto de serie, o corta, en otro idioma y con un H1 ajeno a su título). El rastreo lo apunta y Salud web avisa una vez, sin pedir nada más de esa página. `enlaces` y `mejorar` no la tocan ni gastan IA.
- `lib/seo/posiciones/rules.ts`: el resumen solo cuenta lo que ya tiene respuesta. Antes salía «0 de 27» mientras consultaba.
- `meta`: las descripciones no empiezan todas por «Descubre».
- `comentarios` pasa a probada. El piloto puede preparar `coletilla` y `comentarios`.
- `lib/seo/tareas/ejecutor.ts` y `ejecucion.ts`: «Medir los contactos de la web», que nace de la estrategia, ya la puede hacer Brain. Marcar el aviso en Analytics sigue siendo de una persona, y la tarea lo dice.
- `lib/web/diagnostico/reglas.ts`: un Tag Manager que solo sigue un enlace concreto no cuenta los contactos. Si las reglas no se entienden, no se avisa.
- `lib/seo/expediente/rules.ts`: con los temas confirmados, unos servicios que solo propone la IA no devuelven la web al modo «servicios y zona».
- `lib/seo/inventario/tramite.ts`: checkout, carrito, pedido recibido y «gracias» no salen como páginas aisladas.
- `app/(dashboard)/dashboard/seo/_ui/tarea.tsx`: si la tarea es de varias páginas aisladas, la explicación ya no habla de una sola.
- `lib/seo/vivo/para-cliente.ts`: el informe del mes y la revisión trimestral cuentan cada trabajo con palabras de cliente, juntan los iguales y suman sus páginas. «Qué viene» ya no anuncia lo que está hecho. Las posiciones dicen de qué día son.
- `enlaces`: si las palabras o la frase elegidas no valen, lo intenta una segunda vez sabiendo qué falló. Salió haciendo de Jesús: dos de tres enlaces acababan «a mano».
- Planes sin construir: `PLAN-IMAGENES-ROTAS.md` y `PLAN-CABECERA-CATEGORIAS.md`.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Página de muestra: se probó contra 342 páginas reales de tres webs y solo marca la que lo es.
- Los servicios que vienen de la ficha del cliente o confirma una persona sí mandan sobre los temas.

## Qué verificar manualmente
- MuyNoni → «Medir los contactos» ofrece Brain; tras aceptarlo, dice qué falta en Analytics.
- MuyNoni → Leads y visitas → «Preparar el informe del mes»: se entiende sin saber de SEO. Nunca sale solo.
- MuyNoni → Resumen: pide confirmar temas, no servicios y zona.
- Tras otra auditoría: aviso de la página de ejemplo, y Checkout y Order Failed fuera de las aisladas.

## Revisión
- `revisor-codigo` sobre `33c629d4`: NO APROBAR, con un fallo alto y cuatro menores. Corregidos: la tarea de contactos no se cierra sin lo de Analytics; una dirección mal escrita no para la auditoría; la portada nunca es una página de muestra; la lista de páginas de trámite es cerrada; la regla de Tag Manager solo mira filtros del enlace.

## Pendientes detectados
- El aviso «kiju_contacto» necesita un activador en Tag Manager. Por comprobar: que el plugin lo mande directo a Analytics (plugin 2.7.0).
- Los planes de imágenes rotas y de cabecera de categorías esperan la auditoría del protocolo de decisión.
- Diseño: la rama espera a `auditor-ux`, sin cupo hasta las 18:00.
