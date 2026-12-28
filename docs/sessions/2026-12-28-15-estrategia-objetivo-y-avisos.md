# Estrategia SEO: objetivo al día y quién decide
**Fecha:** 2026-12-28  
**Rama:** fix/estrategia-objetivo-y-avisos  
**Commit:** 25a96601

Encargo ESTRATEGIA-OBJETIVO. Base: `a7753611`. Origen: Enric probó Rfserveis con la sesión de Jesús y no encontraba «Ajustes» ni el botón de aprobar (son de administrador). Al mirarlo, el objetivo partía de 1.403,7 clics y el cliente tenía 888.

## Qué se construyó
- `lib/seo/estrategia/objetivo.ts`: `goalNow`, lo que mide hoy la cifra del objetivo; `saveGoal` usa la misma lectura de 28 días.
- `estrategia/vista.ts`: `partidaVieja`, `metaPrevista` y recuentos sin decimales (`cifraDe`).
- `estrategia/objetivo-form.tsx`, `estrategia-panel.tsx`, `page.tsx`: aviso «Parte de una cifra antigua» con «Revisar la meta»; «Pendiente de dirección» para quien no decide; aviso en marcha si el cliente se queda sin objetivo.
- `lib/seo/metodologia/rules.ts`, `metodologia-panel.tsx`, `resumen/page.tsx`: «espera a dirección» en vez de «te toca» (Estrategia y Rumbo del año).
- `components/app-shell/nav.ts`, `seo-nav.tsx`: nombres de Briefs, Asistentes de IA, Autoridad y Editar en la ruta; cliente visible en proyectos archivados o recién creados.
- `tests/seo-estrategia-c.test.ts`: pruebas de todo lo anterior.
- ESTADO, SEGUIMIENTO y PENDIENTES-ENRIC, con la publicación del 26 dic.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- El aviso no cambia nada solo: rellena el formulario y guarda una persona, porque la meta se acuerda con el cliente.
- Avisa desde un 10 % y 10 unidades de diferencia (una unidad en posición y porcentajes). Con datos de más de 10 días no se dice «ahora».
- La meta sugerida solo sale si el objetivo se mide en clics y alguna apuesta los prevé: hoy más la suma de sus previsiones.
- Los permisos no cambian: Ajustes, Supervisión y aprobar siguen siendo de administrador.

- Dos pruebas de Google Ads (`ads-hallazgos`, `ads-terminos`) fallaban hoy también en `a7753611`: el simulador sortea según el día del calendario y daba otro resultado, también correcto (aviso de la cuenta entera; una búsqueda de «ikea» que ya se propone sola). Se corrigen las pruebas; el código de Google Ads no cambia.

- Versión final `a7753611..25a96601`: `revisor-codigo` (tercera vuelta) y `auditor-ux` (otra auditoría, con contexto limpio) **aprueban**. Batería completa: 5.424 bien, 218 omitidas, ningún fallo.
- Desplegada el 28 dic, 14:48 UTC, con permiso de Enric («publica cuando termine la bateria completa»). 16 de 16 pruebas del servidor bien, 124 migraciones. Vuelta atrás: `bash scripts/rollback.sh`.

### Notas menores para otra tanda
- Pruebas de Ads: falta una prueba con datos fijos del fragmento repetido (`buildProposals`, parte 3), y en el aviso de cuenta entera comprobar que no hubo conversiones entre `from` y `to`.
- Para quien lleve Ads: si una de tres búsquedas con el mismo fragmento ya se propone sola, la frase que cubría las tres no sale.
- «Editar proyecto» muestra «Cliente» en la miga en vez del nombre.
- «Revisar la meta» desaparece si se entra por «Editar objetivo».
- «Administrador» y «dirección» nombran lo mismo en Rumbo del año y en Resumen.
- Un proyecto archivado no dice que lo está. Sin objetivo, la caja resalta también para quien no puede ponerlo.

## Qué verificar manualmente
- Rfserveis → Estrategia, como administrador: sale el aviso y el botón rellena el formulario.
- La misma pantalla con Jesús: «Pendiente de dirección».

## Pendientes detectados
- Sin comprobar: encargos reales en ClickUp al aprobar.
- Tres archivos vacíos por borrar con permiso de Enric (ver la sesión del 26 dic).
- Coste estimado de la consulta en directo de DataForSEO: el código usa 0,002 $.

## Revisiones
Construye Opus 5.6. Rango `a7753611..030c514c`.
- `revisor-codigo` (Sonnet 5.6): primera vuelta, no aprobar. El aviso salía también con una estrategia en marcha del mismo objetivo: descartaba la partida nueva y cambiaba la meta de la que estaba en curso. Arreglado, con prueba. Segunda vuelta: **aprobar**.
- `auditor-ux` (Fable 5.2): primera vuelta, no aprobar (lo mismo, más diez hallazgos menores, todos arreglados). Segunda vuelta: **aprobar**.
- Navegador, con datos inventados: administrador y editor a 1440 px; administrador a 390 px, claro y oscuro. Actualizar, cancelar y guardar funcionan; sin desbordes.
- Queda, menor: si falla la lectura de la estrategia en marcha, el aviso podría ofrecerse de más. «Editar objetivo» no lleva el foco al formulario. Un lector lee «te toca» en fases que piden permiso de edición.
