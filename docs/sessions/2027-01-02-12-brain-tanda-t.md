# Tanda T: lo que sale al seguir haciendo de Jesús
**Fecha:** 2027-01-02  
**Rama:** feature/marca-t-sigue-jesus (encima de feature/marca-s-imagenes-rotas)  
**Commit:** 92edce98

## Qué se construyó
- `lib/seo/salud/audit-rules.ts`: «contenido escaso» ya no sale en la categoría de un blog ni en páginas de trámite. En las de una tienda, sí.
- `lib/seo/mapa/rules.ts` y `mapa.ts`: antes de pedir una página nueva se mira si la web ya la tiene (dirección, título o H1). Si está, se refuerza esa.
- `lib/seo/plan/rules.ts`: «Crear una página sobre «X»» en vez de un título sin tema.
- `lib/seo/tareas/rules.ts`: «Toca un servicio» solo si de verdad lo es (valor 2 o más).
- `lib/seo/tareas/ejecucion.ts`: si la página ya existía, la tarea lo dice; antes hablaba de un borrador que no había.
- `lib/seo/tareas/ejecucion.ts`: productos, categorías, teléfonos y demás avisos del repaso ya no vuelven a encargar lo marcado como hecho. En DecoranWo pedía 14 productos con 9 terminados.
- `enlaces`: una frase sin repasar no se publica. `lib/seo/prepara/datos.ts`: la revisión trimestral calla los trabajos internos, como el informe.
- `tecnico/rotas`: si el enlace roto está en la cabecera, el pie o el lateral, Brain lo cambia allí una vez, pone la redirección y mira en la web que ha cambiado. Sin destino claro, dice dónde está el enlace.
- `encabezados`: sin ningún H1, sube la primera cabecera si habla de lo mismo que el título de la página. Si no, pregunta.
- `actualizar`: dice el nombre del plugin que queda a mano. `imagenes`: aclara que el peso suma todas las copias.
- `lib/seo/salud/audit-rules-tecnico.ts`: `/wp-admin/` cerrado de serie ya no se cuenta como «Google no puede abrir tus estilos», ni lo que solo carga una página oculta. El aviso dice ahora qué archivo es.
- `lib/core/crawl-extract.ts`: una página corta con su menú no es «una web pintada con JavaScript».
- Arreglos (`plan.ts`, `plan-panel.tsx`): dice cuántas horas del mes quedan tras las de la estrategia.

## Migraciones aplicadas
Ninguna.

## Decisiones técnicas tomadas en auto mode
- Una página que ya trata el tema se reconoce con la misma idea que usa la habilidad de página nueva: lleva todas sus palabras. Así la tarea y Brain no se contradicen.

## Hecho en las webs de prueba
- MuyNoni: auditoría nueva (de 188 problemas a 28). 15 enlaces que daban un rodeo van directos, comprobados en la web. Un enlace interno nuevo.

- DecoranWo, publicados y comprobados desde fuera: dos plugins al día, tres iconos del pie con nombre, dos enlaces a una web caída quitados y siete imágenes de la portada más ligeras.

## Revisión
- Construye Opus 5.6. `revisor-codigo` (Sonnet 5.6) sobre 9129af08..d9575345: aprobar, con 3 medios y 2 bajos. Los medios y uno de los bajos, arreglados después. Queda uno: cambiar el pie no hace copia previa de la web, aunque se aprueba antes y se deshace.
- Segunda vuelta, sobre d9575345..be719f5e: **no aprobar**. Un fallo alto: las plantillas leídas se guardaban por conexión, y la conexión es la misma para todas las webs; un trabajo podía ver el pie de otro cliente. Corregido (se guarda por tramo) con su prueba. También el reintento de páginas que quedaron a mano y el H1 por una sola palabra en común. Nunca se publicó.
- En Brain, estas aprobaciones salen a nombre de Enric porque Claude usa su sesión, como acordaron el 1 ene.

## Qué verificar manualmente
- MuyNoni → Palabras → «Rehacer el mapa»: «radiofrecuencia corporal» sale como página por reforzar.

## Pendientes detectados
- `cadenas` sigue sin llegar al menú y al pie: lo manda a una persona.
- El mapa del sitio con páginas ocultas (carrito, cuenta) lo limpia una persona: Brain no sabe hacerlo.
- `PLAN-HORAS-DE-BRAIN.md`: hipótesis, sin auditar.
- Mapa Visual actualizado; `check-architecture-map` en la batería.
- Sin desplegar: espera a `auditor-ux` junto con R y S.
