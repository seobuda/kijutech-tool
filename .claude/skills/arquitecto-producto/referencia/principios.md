# Principios de interfaz para Google Ads

Referencia de la skill `arquitecto-producto`. Nivel 5 de la jerarquía: orienta, no manda sobre `CLAUDE.md`, las decisiones
de `docs/ads/` ni el sistema de diseño. De dónde sale cada idea: `fuentes.md`.

## 1. Para quién diseñamos

| Persona | Qué necesita | Cómo se nota en pantalla |
|---|---|---|
| **Gestora experta** (Eury: consultora PPC, el día a día). **Persona por defecto** | Qué hago ahora, en qué cuenta, y comprobarlo sin salir. Conoce el oficio: no necesita que se le explique | Bandeja priorizada en filas de una línea, la cuenta siempre a la vista, menos clics hasta «Abrir Google Ads», jerga del oficio sin explicar, cifras antes que frases |
| **Dueño** (supervisa, aprueba, ajusta) | Qué pide su decisión, cómo va la cartera, si los avisos sirven | Resumen por excepción, decisiones con su evidencia, ajustes juntos |
| **Lector** (rol `view`) | Ver sin romper | Mismo contenido sin botones de acción; nunca un error por falta de permiso |
| **Persona nueva en la herramienta** (no en el oficio) | Entender qué significa algo concreto de la herramienta | «(?)» y Ayuda, a demanda. **No** se diseña la pantalla para ella: la ayuda se pide, no se impone (cambio del 12 dic 2026: diseñar para la aprendiz llenó Ads de explicaciones) |

Escala real: dos personas y unas 25 cuentas de negocios locales. Lo que resuelve equipos de decenas de personas (paneles
personalizables, reglas de reparto encadenadas, rotación de asignación) aquí es configuración que nadie mantiene.

## 2. Decisión, después evidencia, después cifra

Lo nuestro, aprobado para SEO (`docs/PLAN-UX-SEO.md` §3) y aplicable aquí:
- Cada pantalla empieza por **qué hay que hacer ahora**; después el porqué; al final las cifras.
- **Honestidad del dato**: «no comprobado» nunca se pinta como «bien»; «en riesgo» y no «perdido»; una estimación se dice
  que lo es; con pocos datos, «sin datos suficientes» en vez de un porcentaje que engaña.
- El color nunca va solo: siempre con texto (y a ser posible icono).
- **La honestidad se pinta, no se escribe**: estado visual + una palabra, y la explicación una vez por pantalla
  (`contenido-interfaz/referencia/honestidad-sin-prosa.md`). Repetir «eso no es todo bien» en cada bloque es ruido.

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
- Carpeta de Ads: pestañas como enlaces (`_navigation/account-tabs.tsx`, `view-tabs.tsx`), explicación plegable accesible (`explain.tsx`), tarjeta de hallazgo.
- Formato en `lib/ads/format.ts`; vocabulario en `lib/ads/glossary.ts`. Un formateador local es una copia que se desvía.
- Solo tokens de color (`bg-card`, `text-muted-foreground`, `bg-warning-soft`…), nunca colores fijos.
- Nada de `<div onClick>`: botón o enlace.

## 7. Divulgación progresiva

Lista corta → detalle con evidencia → datos crudos. Lo que no se usa a diario va plegado (`<details>` o `Explain`), pero
solo **la frase de trabajo del caso** (nivel 3 de `contenido-interfaz`: la cifra, la URL, lo que falta) se ve sin
interacción. La receta genérica y el «cómo se comprueba» van plegados con `Explain` o en el detalle (accesible con teclado
y táctil, a diferencia de un `title`). Lo accesible también puede ser corto.

## 8. Presupuesto de pantalla (bloques de primer nivel por vista)

**Desde el 12 dic 2026 hay además presupuesto de prosa** (≤ 150 palabras por vista, ≤ 60 sobre el pliegue; skill
`contenido-interfaz`) y **visual** (≤ 4 tamaños de letra, letra pequeña ≤ 25 %; skill `diseno-visual`). Contar bloques no
basta: un bloque con doce tarjetas desplegadas cuenta como uno.

Contexto: Enric observó el 1 dic 2026 que al entrar al módulo y en la ficha de cuenta hay demasiadas secciones apiladas en
vertical y mucho desplazamiento, y que las herramientas de marketing que conoce no muestran tantas secciones por pantalla.
La auditoría lo había contado: once secciones seguidas en el Resumen de la cuenta (P19) y once tarjetas de cifra antes
del gráfico en Datos (P20). El antecedente propio es «como mucho 4 cifras y una acción principal por pantalla»
(`docs/PLAN-UX-SEO.md` §3, principio 4).

### Presupuesto de pantalla: «una vista, una pregunta»

Regla del módulo desde el piloto (1 dic 2026). Es un presupuesto que se mide, no una ley: el número 5 se eligió por
coherencia con «como mucho 4 cifras y una acción principal» y con el inventario del módulo, y se recalibra con medidas.

1. **Una vista responde a una pregunta operativa**, escrita en `lib/ads/vistas.ts`. Si una pantalla responde a dos
   preguntas que se usan con frecuencia distinta, se parte en vistas con `?vista=`.
2. **Presupuesto: 5 bloques de primer nivel por vista.** Bloque = franja con título o borde propio hija directa de la
   vista (una `Section`, una fila de cifras, una tabla, una banda, un plegado). Una lista homogénea es un bloque. No
   cuentan: cabecera persistente, filas de pestañas, avisos de una línea y el pie de ayuda.
3. **Pasarse exige una excepción escrita** en `docs/ads/PATRONES-UI-ADS.md` §5 (vista, cuántos, por qué). Sin excepción,
   el auditor lo marca.
4. **No se cumple agrupando.** Un bloque no contiene otro bloque. Dentro de un bloque cabe, como mucho, un plegado de
   evidencia, cerrado, con su resumen, y se declara en el recuento. Los sub-apartados con título dentro de un bloque se
   cuentan y se declaran junto al recuento.
5. **Altura antes que recuento.** Junto al número de bloques se declara la altura de la vista por defecto en el peor caso
   y en un día corriente, antes y después del cambio. Una lista sin tope necesita tope, paginación o filas compactas.
6. **El bloque principal arriba.** Objetivo: empieza antes de 450 px desde el borde superior a 1280 y 1440 de ancho
   (a calibrar; cada aviso de una línea suma 48 px y cada línea condicional del titular, 24).
7. **Como mucho 4 cifras destacadas**; las demás, en una tira secundaria o plegadas con su nombre.
8. **Como mucho 3 filas de pestañas** (módulo, entidad, vista) y **ningún índice de anclas**: si hace falta índice, sobran
   bloques. Una barra de filtros o de periodo no es una fila de pestañas.
9. **El estado va en la dirección.** Un valor de `vista` desconocido cae en la vista por defecto.
10. **Nada que pida acción hoy queda detrás de una pestaña sin señal**: la pestaña enseña su recuento, y lo urgente sale
    en la vista por defecto.

**Lo que sobra va, por este orden, a:** eliminarlo si duplica algo que ya tiene sitio → la cabecera persistente si es
identidad o estado de la entidad → una vista si responde a otra pregunta → un plegado con resumen si es consulta
ocasional → el pie de ayuda si es referencia → Ajustes si es técnico.

En `planificar` y `diseñar`: declara para cada vista tocada su pregunta, sus bloques antes y después, su altura estimada
y las excepciones que pide.

## 9. Coherencia entre pantallas

- Una sola regla para volver: la navegación vive en la columna global y en las pestañas; los botones de cabecera son para acciones de la pantalla.
- Una entidad, una tabla: si dos pantallas muestran la misma lista con columnas distintas, una sobra o enlaza a la otra.
- Un nombre por concepto (el del glosario) en títulos, botones, migas y mensajes.
