# Principios de interfaz para Google Ads

Referencia de la skill `arquitecto-producto`. Nivel 5 de la jerarquía: orienta, no manda sobre `CLAUDE.md`, las decisiones
de `docs/ads/` ni el sistema de diseño. De dónde sale cada idea: `fuentes.md`.

## 1. Para quién diseñamos

| Persona | Qué necesita | Cómo se nota en pantalla |
|---|---|---|
| **Gestora** (consultora PPC, el día a día) | Qué hago ahora, en qué cuenta, y comprobarlo sin salir | Bandeja priorizada, la cuenta siempre a la vista, menos clics hasta «Abrir Google Ads» |
| **Dueño** (supervisa, aprueba, ajusta) | Qué pide su decisión, cómo va la cartera, si los avisos sirven | Resumen por excepción, decisiones con su evidencia, ajustes juntos |
| **Lector** (rol `view`) | Ver sin romper | Mismo contenido sin botones de acción; nunca un error por falta de permiso |
| **Gestora nueva** | Entender qué significa cada cosa | Vocabulario del glosario, explicaciones visibles (no solo al pasar el ratón) |

Escala real: dos personas y unas 25 cuentas de negocios locales. Lo que resuelve equipos de decenas de personas (paneles
personalizables, reglas de reparto encadenadas, rotación de asignación) aquí es configuración que nadie mantiene.

## 2. Decisión, después evidencia, después cifra

Lo nuestro, aprobado para SEO (`docs/PLAN-UX-SEO.md` §3) y aplicable aquí:
- Cada pantalla empieza por **qué hay que hacer ahora**; después el porqué; al final las cifras.
- **Honestidad del dato**: «no comprobado» nunca se pinta como «bien»; «en riesgo» y no «perdido»; una estimación se dice
  que lo es; con pocos datos, «sin datos suficientes» en vez de un porcentaje que engaña.
- El color nunca va solo: siempre con texto (y a ser posible icono).

## 3. Modo «operar»: herramienta de trabajo, no web de marca

Una herramienta de trabajo se juzga por lo rápido que se lee y por lo previsible que es, no por su personalidad.
- Mismo aspecto para la misma cosa en todas las pantallas: si un botón «Guardar» se ve distinto en dos sitios, uno está mal.
- El acento de color solo para la acción principal, la selección y el estado.
- Todos los estados de cada control (encima, foco, activo, desactivado, cargando, error).
- Esqueleto de carga con la forma de lo que va a llegar, no un indicador genérico.
- Estados vacíos que enseñan qué hacer.
- Transiciones cortas y solo si ayudan; ninguna animación en acciones que se repiten muchas veces al día.
- Una ventana modal no es la primera opción: casi siempre hay un sitio en la propia página.
- Se permiten densidad, tablas largas y patrones estándar (pestañas, migas, paleta de comandos).

**Rechazar** en este módulo: rejillas de tarjetas idénticas para todo, efectos de cristal o degradados en texto, sombras
duras, etiquetas decorativas en mayúsculas sobre cada título, minigráficas decorativas sin pregunta detrás, emoji como
icono, buscar una «firma» estética propia. Los indicadores con contexto (`components/ui/kpi.tsx`, `StatCard`) sí son
legítimos aquí: una cifra con su objetivo y su tendencia es trabajo, no decoración.

## 4. Jerarquía

- **Un punto focal por vista**: lo que la gestora debe ver primero.
- **El peso y el color jerarquizan antes que el tamaño**: con un mismo cuerpo de letra, tres niveles (principal en peso
  medio-alto y color de primer plano, secundario en peso medio, apagado en `text-muted-foreground`).
- Escala tipográfica corta en pantallas densas; no subir de tamaño para destacar lo que se puede destacar con peso.
- La «prueba de entornar los ojos»: si se difumina la pantalla, ¿se sigue viendo qué importa?

## 5. Densidad

- La densidad es una decisión que se fija, no un accidente: celdas compactas, cifras con `tabular-nums`, bordes finos en
  vez de sombras para separar.
- Densidad alta se acepta en tablas de trabajo (Cartera, Datos, Términos); en pantallas de decisión (Hoy, hallazgo) menos
  bloques y más aire.
- Contrastar siempre con los tokens de `app/globals.css` (radio base, sombras, colores de estado): no se inventan valores.

## 6. Usar lo que existe

Orden de preferencia: HTML nativo → pieza de `components/ui/` → pieza de la carpeta de Ads → algo nuevo dentro de la
carpeta de Ads (nunca en `components/ui/` sin aprobación).
- `components/ui/page.tsx`: `PageHeader`, `Section`, `Badge`, `StatCard`, `EmptyState`, `Skeleton`.
- Carpeta de Ads: pestañas como enlaces (`ads-tabs.tsx`), explicación plegable accesible (`explain.tsx`), tarjeta de hallazgo.
- Formato en `lib/ads/format.ts`; vocabulario en `lib/ads/glossary.ts`. Un formateador local es una copia que se desvía.
- Solo tokens de color (`bg-card`, `text-muted-foreground`, `bg-warning-soft`…), nunca colores fijos.
- Nada de `<div onClick>`: botón o enlace.

## 7. Divulgación progresiva

Lista corta → detalle con evidencia → datos crudos. Lo que no se usa a diario va plegado (`<details>` o `Explain`), pero
**el texto de trabajo** (la receta, «cómo se comprueba») se ve sin interacción: un tooltip no llega a teclado ni a táctil.

## 8. Presupuesto de pantalla (bloques de primer nivel por vista)

Contexto: Enric observó el 1 dic 2026 que al entrar al módulo y en la ficha de cuenta hay demasiadas secciones apiladas en
vertical y mucho desplazamiento, y que las herramientas de marketing que conoce no muestran tantas secciones por pantalla.
La auditoría lo había contado: once secciones seguidas en el Resumen de la cuenta (P19) y once tarjetas de cifra antes
del gráfico en Datos (P20). El antecedente propio es «como mucho 4 cifras y una acción principal por pantalla»
(`docs/PLAN-UX-SEO.md` §3, principio 4).

> **PENDIENTE DE LA REGLA DEL PILOTO.** El número máximo de bloques de primer nivel por vista, qué cuenta como bloque, qué
> se hace con lo que sobra (sub-pestaña, plegado, otra pantalla) y las excepciones los fija el diseño del piloto (Fable,
> fase D) y se registran en `docs/ads/PATRONES-UI-ADS.md`. **No inventes un número hasta entonces.** Mientras tanto, en
> `planificar` y `diseñar`, cuenta y declara cuántos bloques de primer nivel tiene la vista antes y después del cambio.

## 9. Coherencia entre pantallas

- Una sola regla para volver: la navegación vive en las pestañas; los botones de cabecera son para acciones de la pantalla.
- Una entidad, una tabla: si dos pantallas muestran la misma lista con columnas distintas, una sobra o enlaza a la otra.
- Un nombre por concepto (el del glosario) en títulos, botones, migas y mensajes.
