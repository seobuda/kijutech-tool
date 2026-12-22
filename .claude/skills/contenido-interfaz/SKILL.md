---
name: contenido-interfaz
description: Diseño de contenido (UX writing) para las pantallas del panel - cuánto texto, dónde va y con qué palabras. Presupuestos de palabras por pieza y por vista, honestidad del dato con estados visuales en vez de frases, divulgación por pericia (la usuaria es experta en PPC) y recorte de texto. Úsala al escribir o revisar cualquier texto visible (títulos, notas, ayudas, avisos, estados vacíos, errores, botones) y siempre que una pantalla «tenga mucho texto» o «agobie». Se aplica a Google Ads y vale para cualquier pantalla del panel.
argument-hint: "escribir|recortar|revisar <pantalla, componente o texto>"
---

# Contenido de interfaz

Origen: Eury y Enric vieron Google Ads el 12 dic 2026 y su primera impresión fue «agobiante, demasiado texto». Medido ese
día en producción: Hoy 2.639 palabras visibles, Resumen de la cuenta 2.884 (10 pantallas de alto), Cartera con el 60 % del
texto en letra de 12 px. La causa no fue un descuido: las reglas empujaban a explicar (persona «gestora nueva», honestidad
escrita en frases) y nada contaba palabras. Esta skill es el freno.

Argumentos (si la skill viene precargada en un agente, no hay argumentos: sigue la tarea recibida): `$ARGUMENTS`

Las referencias están en `.claude/skills/contenido-interfaz/referencia/`.

## 1. Para quién se escribe

**La lectora por defecto es experta en PPC** (Eury: gestora de Google Ads; Enric: dueño). Conoce CPL, CPA, cuota de
impresiones, nivel de calidad y PMax. Es nueva en la herramienta, no en el oficio. **Fuera de Ads, la lectora es quien usa esa
pantalla** (Operaciones y Equipo: todo el equipo; SEO y webs: quien lleva el proyecto; páginas públicas: un cliente, sin
jerga): cambia el vocabulario que se da por sabido, no los presupuestos. Consecuencias:

- La jerga del oficio va **sin explicar en pantalla**. Si hace falta matiz (cómo calculamos algo), va al «(?)».
- Lo didáctico («por qué importa», «qué hacer» genérico) **no se repite cada vez**: se pliega o va al detalle.
- La herramienta habla con datos: una cifra con su referencia dice más que una frase sobre ella.
- **Lo propio de la herramienta no es jerga del oficio** («modo sombra», «sin comprobar», «casos de oro», «lote de
  términos»): lleva siempre su «(?)» con la definición del glosario, corta. Eury es nueva en la herramienta.

## 2. Los cuatro niveles del texto (y dónde vive cada uno)

| Nivel | Qué es | Dónde | Presupuesto |
|---|---|---|---|
| **1. Etiqueta** | Nombre de algo: título, pestaña, columna, cifra, botón, insignia | Siempre visible | Título de página ≤ 4 palabras · título de bloque ≤ 5 · botón 1-3 (verbo + nombre) · insignia ≤ 2 · etiqueta de cifra ≤ 3 |
| **2. Dato con contexto** | La cifra y su referencia: «55,53 € · objetivo 45 €», «▲ 12 % vs 30 d antes» | Siempre visible, junto a la cifra | Nota bajo una cifra ≤ 6 palabras, 1 línea |
| **3. Frase de trabajo** | Lo imprescindible para decidir o actuar ahora: el porqué de un aviso concreto, lo que falta | Visible, junto al control al que afecta | 1 frase ≤ 20 palabras (objetivo 14). Máximo 2 por bloque |
| **4. Explicación** | Cómo se calcula, de dónde sale el dato, salvedades, receta paso a paso | Plegado: «(?)», `Explain`, detalle del hallazgo, Ayuda | ≤ 40 palabras en un «(?)». Si necesita más, el defecto es de diseño |

**Presupuesto por vista** (lo mide `revision-visual` con `palabras_de_prosa`): **≤ 150 palabras de prosa visibles** (frases
de 8 o más palabras) en una vista de trabajo, **≤ 60 sobre el pliegue**, **ninguna frase de 25 palabras o más**. Un panel
denso con excepción escrita tiene más cifras, no más prosa: el mismo presupuesto de prosa.

Pasarse del presupuesto es un hallazgo **objetivo** (clase D para el auditor), no una preferencia estética. **Régimen hasta
calibrarlo con Eury:** el objetivo informa; lo que bloquea es **empeorar** una vista frente a su línea base (más prosa,
una frase larga nueva, un texto repetido nuevo). Las cifras y nombres de medida son los de
`.claude/skills/revision-visual/scripts/medir-pantalla.js` (prosa = frases de 8 o más palabras que no son títulos,
enlaces, botones ni celdas).

## 3. Reglas

1. **Carga el sentido en las dos primeras palabras.** «CPL +38 % en Marca», no «Se ha detectado que el CPL…».
2. **Una cosa se dice una vez por pantalla.** La frescura de los datos va una vez en la cabecera, no al pie de cada tarjeta.
   La advertencia «no comprobado no es bien» se dice con el estado visual (§4), no con una frase en cada bloque.
3. **El dato antes que la frase.** Si una frase describe una cifra que se puede pintar (barra, delta, recuento), se pinta y
   se borra la frase.
4. **Nada de párrafo introductorio** bajo un título que explique qué es la pantalla o el bloque. El título y el contenido
   se explican solos; si no, el título está mal.
5. **Nada de disculpas por el diseño.** Una ayuda que explica por qué dos cifras no cuadran («el periodo acaba 2 días antes
   que el de arriba…») señala una incoherencia: se arregla la incoherencia, no se escribe la nota.
6. **Lo didáctico se pliega por defecto.** «Por qué importa» y «Qué hacer» genéricos de un tipo de hallazgo: plegados en
   la lista, abiertos en el detalle del hallazgo. La frase de trabajo propia del caso (la cifra, la URL) sí se ve.
7. **Tooltip y «(?)» sin instrucciones.** Lo que hace falta para completar la tarea va visible y corto; el «(?)» es para
   definiciones y método. No repite la etiqueta. Si no hay nada útil que decir, no se pone «(?)».
8. **Etiquetas, no frases, en celdas.** «Sin presupuesto 18 %», no «sin presupuesto en 18 de cada 100» en cada fila; la
   unidad y el significado van en la cabecera de la columna.
9. **Botones verbo + nombre**, mayúscula solo inicial, y la acción conserva el nombre en todo el flujo.
10. **Estado vacío = titular + una frase + un botón.** Titular ≤ 8 palabras; frase ≤ 15; nada mientras carga.
11. **Errores junto a su origen**, específicos y con remedio, sin códigos (`publicError()` al usuario, detalle a registros).
12. **Ningún código interno en pantalla** (`FORECASTING_SET_TARGET_CPA`, `p.health`): etiqueta del glosario o se omite.
13. **Mensajes según su alcance**: banda de página solo para lo crítico del sistema y en una línea; lo de un bloque, encima
    del bloque; lo de un campo, junto al campo.
14. **Vocabulario** de `lib/ads/glossary.ts` (vigilado por `tests/ads-idioma.test.ts`); formato de `lib/ads/format.ts`.

## 4. Honestidad del dato sin prosa

Las reglas de honestidad del proyecto siguen intactas («no comprobado» nunca es «bien»; «en riesgo», no «perdido»; «sin
datos suficientes» en vez de un porcentaje engañoso). Cambia **cómo se dicen**: con estado visual y una palabra, no con una
frase. Detalle y equivalencias en `referencia/honestidad-sin-prosa.md`.

## 5. Modos

### `escribir <pieza>`
Antes de escribir: ¿qué nivel es (§2)? ¿Su presupuesto? ¿Existe ya la palabra en el glosario? Escribe la versión corta
primero; añade solo si falta algo para decidir.

### `recortar <pantalla o componente>`
Pasada de sustracción. Para cada texto visible, una fila: texto · palabras · nivel · decisión (**quitar**, **acortar**,
**convertir en dato**, **plegar**, **decir una vez**, **mantener**) · nuevo texto. Empieza por lo que está sobre el
pliegue y por lo que se repite. Ejemplos reales del módulo en `referencia/ejemplos-ads.md`. Entrega también el recuento
antes y después.

### `revisar <rama o pantalla>`
Lista de comprobación del §6 con evidencia `archivo:línea` o medida del navegador.

## 6. Lista de comprobación

- [ ] Prosa visible por vista ≤ 150 palabras, ≤ 60 sobre el pliegue; ninguna frase ≥ 25 palabras; y nunca más que la
      línea base de la vista.
- [ ] Cada etiqueta dentro de su presupuesto (§2).
- [ ] Ningún texto de 5 o más palabras pintado 3 veces o más en la misma vista.
- [ ] Ningún párrafo introductorio ni disculpa por el diseño.
- [ ] Honestidad con estado visual + palabra (§4), no con frase repetida.
- [ ] Lo didáctico, plegado en listas.
- [ ] Ningún código interno visible.
- [ ] Glosario y formato centralizados.

## 7. Referencias

| Archivo | Ábrelo cuando… |
|---|---|
| `referencia/honestidad-sin-prosa.md` | Un texto existe para avisar de que un dato es parcial, viejo, estimado o no comprobado |
| `referencia/ejemplos-ads.md` | Vas a recortar: casos reales del módulo, antes y después |
| `referencia/redaccion-base.md` | Reglas de base de redacción (nombres, verbos, errores, vacío, propias de Ads) |
| `referencia/fuentes.md` | Quieres saber de dónde sale una cifra o una regla |
