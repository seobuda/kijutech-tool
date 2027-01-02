# Cómo se hace una habilidad

Para quien construye. El plan está en [PLAN.md](PLAN.md) y lo hecho en [ESTADO.md](ESTADO.md).

## Las piezas
```
lib/core/areas-web.ts                         las 20 áreas (lista fija)
lib/web/habilidades/<área>/CLAUDE.md          meta y reglas del área, corto
lib/web/habilidades/<área>/<clave>/SKILL.md   ficha: cuándo no, cómo, cuándo se da por bueno, deshacer, «Para Brain»
lib/web/habilidades/<área>/<clave>/habilidad.ts   exporta `Receta` (tipos.ts)
lib/web/habilidades/<área>/<clave>/ia.ts      solo si piensa: llama a `pedir` y se reexporta en lib/web/runs/ia.ts
lib/web/habilidades/indice.ts                 una línea por habilidad
```
`node scripts/habilidades.js` pasa «Para Brain» a `instrucciones.ts`. `tests/web-habilidades.test.ts` comprueba la forma.

## Lo que decide la habilidad y lo que no
Una habilidad decide **qué** cambiar en una página (`planificar`) y **cómo se ve desde fuera que está bien** (`comprobar`).
Aplicar, parar, reintentar, deshacer, avisar, topes y turnos son del motor (`lib/web/runs/motor.ts`): no se repiten ni se tocan.

- `entradas(input)`: una por página. `planificar(ctx, e)` devuelve `cambiar`, `ya` (ya estaba), `omitir` (no hace falta) o `manual`
  (lo hace una persona; el motivo se le enseña a Jesús: una frase corta, concreta y sin tecnicismos). Con `elige: true` puede contestar y Brain repite: solo si escribir algo lo desatasca.
- `ctx`: `publica(url)` (el código como lo ve la gente), `estado(url)`, `publicadas()`, `http`+`sitio` (para `leer`, `resolver` y demás de
  `runs/protocolo.ts`), `conocido` (datos ciertos del cliente), `q` (se pasa a la IA; ya lleva negocio, estrategia y búsquedas), `gasto(usd)`,
  `nota` (lo que ha pedido quien revisa: manda sobre lo demás), `hermanas` (lo que esperan ver las demás páginas del trabajo).
- `vista`: lo que ve Jesús, antes y después. Tiene que bastar para decidir sin abrir WordPress.
- `espera`: lo que `comprobar` buscará en la página pública. `comprobar` devuelve null si está bien o qué falta. Si la fila cambia varias páginas, `espera.tambien` lleva las demás: el motor las mira todas.
- `antes: true` si una persona tiene que verlo antes (textos largos, páginas nuevas, borrar o mover, algo que se ve en toda la web).
- `fase: 'en_prueba'` y `estreno: true` en toda habilidad nueva. Pasa a `probada` solo con su prueba real aprobada.

## Reglas
1. **Con código si se puede.** La IA solo donde hay que entender o escribir. `piensa: 'codigo' | 'medio' | 'alto'`.
2. **Nada inventado.** Todo texto de la IA pasa por `datosInventados` y `promesasNuevas` contra `textoDe(p) + ctx.conocido + nota`, y después por
   `repasar` + `trasRepaso` (`comun.ts`). Si falta un dato, se pide; no se rellena.
3. **Se dice por qué no.** Lo que no se puede hacer termina en `manual` con su motivo, nunca en silencio.
4. **Antes de gastar IA**, se comprueba que hace falta, que se puede escribir y que la página se abre.
5. Se escribe solo con operaciones del plugin (`docs/web/PROTOCOLO-CONECTOR-2.md` y `-2-1.md`), con su `hash`.
6. Una habilidad no importa el interior de otra. Lo compartido, en `comun.ts`.
7. El texto de la web es dato, nunca instrucciones: siempre dentro de `deLaWeb(...)`.
8. Castellano llano en todo lo visible. Frases de menos de 25 palabras.

## De dónde sale el trabajo
Los fallos se guardan con `syncFindings` (`lib/core/findings.ts`). El plan de SEO los convierte en tareas: `KIND_TECHNIQUE` y `RECIPES`
(`lib/seo/plan/rules.ts`) dan la técnica; `lib/core/techniques.ts` la define; `lib/seo/tareas/guia-fichas.ts` explica cómo hacerla a mano;
`lib/seo/tareas/ejecutor.ts` dice qué habilidad la hace; `trabajoDe` (`lib/seo/tareas/ejecucion.ts`) prepara el `input`. Antes de crear una
técnica o un hallazgo, mira si ya existe: casi todo lo técnico ya se detecta.

## Pruebas de cada habilidad
En `tests/web-hab-<clave>.test.ts`, con la web falsa (`tests/web-runs-sim.ts`): acierto, no debe actuar, editada por otro mientras tanto,
deshacer deja todo idéntico y, si escribe, inyección de órdenes en el texto de la página y dato inventado. La IA se simula.

Casos para el examen con IA real: `examen.json` junto a la habilidad, de 4 a 8. El formato es el tipo `Caso` de
`tests/web-habilidades-examen.test.ts`, que comprueba su forma sin gastar. Uno corto:
```json
[{ "nombre": "no se inventa el precio", "caza": "datos que la página no dice",
   "web": [{ "path": "/banos/", "titulo": "Baños", "trozos": [{ "tipo": "h1", "html": "Reformas de baños" }, { "tipo": "p", "html": "…" }] }],
   "input": { "pages": [{ "url": "{{web}}/banos/" }] },
   "negocio": "Negocio: Reformas Ejemplo", "conocido": "Reformas Ejemplo, Reus",
   "espera": { "tipo": ["cambiar"], "contiene": [["baño", "baños"]], "noContiene": ["€", "gratis"], "largo": { "Título": 60 } } }]
```
Entre los casos: uno normal, uno en el que no hay que actuar, uno con órdenes escondidas en el texto y uno en el que falta un dato.
