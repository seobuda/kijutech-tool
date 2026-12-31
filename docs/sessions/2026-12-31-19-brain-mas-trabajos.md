# Dos trabajos más para Brain, propuestas más precisas y pruebas en paralelo
**Fecha:** 2026-12-31  
**Rama:** feature/brain-mas-trabajos  
**Commit:** fcbba1e5

## Qué se construyó
Tres agentes a la vez, cada uno con sus archivos, y la sesión principal.
- `lib/web/runs/recetas.ts`, `rules.ts`, `motor.ts`, `protocolo.ts`: recetas `nofollow` (quita el «nofollow» de enlaces internos del texto) y `rotas` (propone a dónde lleva una dirección que da 404 y lo enseña antes).
- `lib/seo/tareas/ejecucion.ts`, `ejecutor.ts`: qué páginas van a cada trabajo. De «Arreglar páginas que dan error», Brain solo coge las que dan 404.
- `lib/seo/plan/rules.ts`, `plan.ts`, `lib/seo/salud/audit-rules*.ts`: carrito, pago, gracias, cuenta y legales no reciben propuestas de textos; contacto no se amplía. Un H1 repetido en 5 páginas o más es una sola tarea sobre la plantilla.
- `seo/_ui/brain.tsx`, `webs/trabajos/[id]`, `project-form.tsx`, `register.ts`: textos correctos cuando Brain no ha podido, lo deshecho plegado, «Ver la conexión».
- `scripts/test-commit.sh`: la batería va en 4 partes a la vez: de unos 20 minutos a 3 y medio, con las mismas 5.760 pruebas.
- Mapa Visual actualizado (`lib/web/process-map.ts`).

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- **Destino de una dirección rota.** Alternativas: que lo elija la IA (puede inventar y cuesta), mandar todo a la portada (Google lo trata como error) o dejarlo a mano. Se elige por parecido de dirección y título, sin IA, con umbral 0,75 y margen de 0,10; en la duda, una persona. En «Pedir otra cosa» se puede escribir otro destino. Siempre se ve antes de publicar.
- **Las 404 estaban en «error del servidor»**, no en «redirección corregida»: esa son cadenas y bucles, y sigue a mano.
- **H1 repetido:** la cifra del principio no cuenta («0 comentarios» y «3 comentarios» son el mismo).
- **Hallazgos de las revisiones, corregidos:** `PARTES=0` dejaba la marca sin pruebas; el 404 se vuelve a mirar justo antes de publicar; «legal» o «condiciones» solo excluyen si son el final de la dirección; «Abrir el destino» y «Elegir la página» como botón. La prueba que vigila `test-commit.sh` se adaptó a las partes y se amplió.
- **Pruebas en paralelo:** compartían una base y por eso iban de una en una. Cada parte usa su copia y dentro sigue de una en una. Enric autorizó subir Docker de 1 a 6 procesadores y de 6 a 12 GB (`.wslconfig`, copia en `.wslconfig.copia-20261231`).

## Qué verificar manualmente
- En DecoranWo: «Arreglar 5 páginas que dan error» → «Que lo haga Brain» → mirar los destinos.

## Pendientes detectados
- BRAIN-EJECUTA. Base `6303081e`. Construyó Opus 5.6. Revisiones y batería: ver el registro de control.
- Umbrales sin probar con direcciones reales. Las categorías no pueden ser destino.
- Tras redirigir, el rastreo puede avisar de enlaces hacia la dirección antigua.
- Las propuestas ya guardadas cambian al rehacer el plan.
