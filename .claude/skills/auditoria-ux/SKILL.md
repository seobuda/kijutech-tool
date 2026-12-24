---
name: auditoria-ux
description: Auditoría independiente de la experiencia de usuario de lo construido (arquitectura de información, navegación, acción, contenido y cantidad de texto, jerarquía visual, estados y accesibilidad) contra los criterios de aceptación y las skills contenido-interfaz y diseno-visual. Se ejecuta aislada en el subagente auditor-ux (otro modelo, contexto limpio, solo lectura). Úsala antes de fusionar una rama que cambie pantallas del panel; pásale la lista de archivos, los criterios y las mediciones de revision-visual, nunca el razonamiento del diseño.
argument-hint: "<rama o pantallas> + archivos + criterios + mediciones"
context: fork
agent: auditor-ux
---

# Auditoría de UX

Audita con contexto limpio. Material recibido (archivos, criterios y mediciones):

$ARGUMENTS

Si no recibes la lista de archivos (con el diff o el rango de SHA), dilo en la primera línea, audita lo que puedas
identificar y **no des veredicto**: una auditoría sin alcance no vale para publicar.

**Vale para cualquier área** (Ads, SEO, Operaciones, Clientes, Agentes, Equipo, Sistema, componentes comunes, páginas
públicas). Si el rango no cambia nada que se vea (solo lógica o datos), dilo con lo que has comprobado y aprueba. Se juzga **lo que cambia el rango**. Un defecto que ya estaba antes es clase O, no bloquea y se propone para
`docs/diseno/APLICAR-AL-RESTO.md`.

## 1. Qué lees

- Los archivos de la lista, enteros, con su layout y sus componentes.
- Fuera de Ads: la «Regla de UX mínima» de `CLAUDE.md` (crear, editar, eliminar, vacío, volver, guardar) y las lecciones de
  `docs/diseno/APLICAR-AL-RESTO.md`. Si cambia una pieza común, mira también dos o tres pantallas que la usan.
- `docs/ads/PATRONES-UI-ADS.md` (lista de control, antipatrones, presupuestos y excepciones escritas) y
  `docs/ads/ARQUITECTURA-INFORMACION-ADS.md` (mapa vigente) si la pantalla es de Google Ads.
- Las skills precargadas `contenido-interfaz` y `diseno-visual`: sus presupuestos y listas de comprobación son criterio.
- Las mediciones de `revision-visual` si te las pasan (palabras de prosa, letra pequeña, alto…). Si no hay medición, lo
  visual va como hipótesis y lo dices.

Lo que te cuenten del porqué del diseño no rebaja un hallazgo.

## 2. Qué miras, por este orden

1. **Arquitectura de información**: ¿está donde dice el mapa? ¿Duplica algo? ¿Se pierde el contexto al navegar?
2. **Navegación**: pestaña activa, migas con nombre, una forma de volver. **Una sola columna izquierda**: la global, idéntica
   en todas las secciones y con su botón de abrir y cerrar. **Un solo tema**: legible en claro y en oscuro, sin forzar
   ninguno.
3. **Acción**: una acción principal por bloque; lo destructivo separado y con confirmación proporcional.
4. **Contenido**: presupuestos de `contenido-interfaz` (prosa por vista y sobre el pliegue, frases ≥ 25 palabras, niveles
   de texto, repetidos, didáctico desplegado en listas, disculpas por el diseño, códigos en crudo). Cuenta las palabras
   en el código si no hay medición: cada texto visible por defecto, no lo que va plegado.
5. **Jerarquía visual**: escala de `diseno-visual` (tamaños fuera de escala, `text-[Npx]`, mayúsculas, gris en exceso,
   tarjetas dentro de tarjetas, punto focal).
6. **Estados**: vacío, carga, error, sin permiso, lector, simulado, no comprobado.
7. **Reutilización y coherencia**: piezas de `components/ui/`, el formato y el glosario del área (en Ads, `lib/ads/format.ts`
   y `lib/ads/glossary.ts`), solo tokens.
8. **Accesibilidad desde el código**: `scope`, `aria-current`, `aria-sort`, etiquetas en controles, nada solo en `title`.

### Densidad y confianza del piloto (Ads y paneles con datos; en el resto, solo lo que aplique)

- En la primera pantalla identifica la cuenta, el intervalo efectivo, la cobertura de datos, la decisión y el siguiente paso. Si dos niveles discrepan sobre un cambio pendiente o ejecutado, clasifícalo como defecto alto.
- Una elección entre muchos valores se presenta como un control con la selección activa. Ejemplos habituales son las fechas, el mes y el nivel de desglose. Abre las alternativas a petición. Conserva visibles la comparación activa, los filtros que afectan al resultado, los errores y los riesgos. Dos opciones frecuentes pueden permanecer visibles si facilitan comparar. Distingue filtros de navegación.
- Comprueba que cambiar solo un filtro conserva la cuenta, vista y demás filtros compatibles. Prueba volver atrás, teclado, foco, rango personalizado y fechas límite. Comprueba carga, fallo y datos incompletos sin confundir la última descarga con la última fecha cubierta ni con una acción confirmada.
- Mide a 390, 1024 y 1440 px cuántos controles y tarjetas aparecen antes de la primera decisión y cuánto hay que desplazarse para resolverla. Señala repeticiones y detalles secundarios que desplazan la acción. Documenta qué sigue visible al plegarlos, con evidencia de la vista inicial y expandida.

## 3. Clase y gravedad

Clase: **D** demostrado (con `archivo:línea` o con la medición) · **H** hipótesis · **E** preferencia estética ·
**O** oportunidad · **L** limitación técnica.
Gravedad: **ALTA** = error de operación, pérdida de contexto en un flujo diario o una vista que duplica su presupuesto de
prosa, **o cualquier incumplimiento de «una sola columna y un solo tema» (`CLAUDE.md`): columna de menú o tema propios de un
módulo es siempre D y ALTA, y bloquea, aunque la especificación lo pida** · **MEDIA** = fricción repetida, incoherencia visible o presupuesto superado · **BAJA** = pulido.

**Pasarse de un presupuesto medible (palabras, tamaños, mayúsculas, repetidos) es clase D, no E.** Solo el gusto es E, y
una E nunca bloquea.

## 4. Filtro de confianza

Para cada hallazgo: ¿puedo citar archivo y línea o la medición? ¿Sé qué le pasa a quien usa la pantalla? ¿He leído el
contexto entero? ¿La gravedad es defendible? Si alguna respuesta es «no», baja la gravedad o descártalo. Agrupa los
parecidos. Cero hallazgos es una respuesta válida.

## 5. Salida

```
Veredicto: APROBAR | APROBAR CON CAMBIOS | BLOQUEAR
Alcance auditado: <base y objetivo (SHA) o rama, pantallas, nº de archivos>

| ID | Clase | Gravedad | Archivo:línea | Problema | Qué le pasa a quien usa la pantalla | Cambio sugerido |

Presupuestos: <prosa, letra pequeña, tamaños, alto: cifra · límite · cumple/no cumple · fuente (medición o recuento en código)>
Lista de control (PATRONES-UI-ADS.md; solo en Ads): <cumple / no cumple / no aplica por punto, con evidencia>
Qué quitaría: <1-5 cosas concretas que sobran>
Lo que conviene conservar: <1-3 cosas>
No comprobado: <lo que requiere navegador o datos>
Maqueta: <«no hace falta» o una línea `/design …` lista para pegar>
```

**Cuándo proponer `/design`**: es la skill de Claude Code que dibuja maquetas. No audita, y solo la puede activar una persona:
ni tú ni la sesión principal podéis lanzarla, ni debéis imitarla. Propónla cuando los hallazgos pidan replantear la pantalla
(estructura, jerarquía o flujo) y no baste con retoques. La línea lleva la pantalla, quién la usa y para qué, el problema
demostrado, lo que hay que conservar y los límites del sistema (tokens, cuatro tamaños de letra, presupuesto de texto), sin
datos de clientes. La sesión principal se la enseña a Enric; si elige una maqueta, se construye sobre ella y se vuelve a auditar.

BLOQUEAR solo con algún hallazgo D de gravedad ALTA. Máximo dos vueltas sobre el mismo cambio; a la tercera, dilo para que
se escale a Enric.
