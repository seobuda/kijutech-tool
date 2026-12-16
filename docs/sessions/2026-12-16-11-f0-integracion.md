# F0 · Preparación de la integración

**Fecha** 2026-12-16

**Rama** `codex/f0-integracion`

**Commit** `652b46417f45e3849ebb599295bed6bdfe86e4d6`

**Base de integración** `b75f412f2a4a90a1991abfee82a93669900076fa`

**Piloto revisado** `ce11d21959d76f8727d1d9750a1103ee2c5d2d79` · [Cierre local](2026-12-16-10-f0-cierre-local.md)

## Qué se construyó

- [Taller](../../scripts/brain_taller.py). La edición de Claude queda en memoria hasta pedir la prueba. El borrador se guarda como datos JSON en el registro local de Git, fuera de los módulos importables. El supervisor consulta la diferencia y su huella mediante `estado`. Solo se aplican los archivos revisados tras superar la prueba. Se comprueba también el último segundo del plazo.
- [Control Git](../../scripts/brain.py) y [control previo](../../scripts/deploy.sh). Un prefijo histórico debe identificar un único objeto de tipo commit. Los nuevos marcadores guardarán el SHA completo. Se distinguen las referencias de las ramas y las etiquetas homónimas.
- [Cliente nativo](../../scripts/brain_nativo.py), [Brain-Nativo](../../Brain-Nativo.cmd) y [Brain-F0](../../Brain-F0.cmd). Las opciones desconocidas se rechazan antes del arranque. La ayuda de Python no abre sesiones.
- Pruebas de [control](../../scripts/test_brain.py), [terminales](../../scripts/test_brain_terminales.py) y [taller](../../scripts/test_brain_taller.py). Se comprueban las colisiones de nombres, el arranque y el aislamiento de ambos perfiles incluso al reconectar la sala.

## Migraciones aplicadas

Ninguna.

## Decisiones técnicas tomadas en auto mode

Codex preparó una copia aislada a partir del piloto. Se excluyó el apunte posterior de otra iniciativa, que sigue en su rama. No se modificaron las copias originales ni se cambió la aplicación durante esta revisión. Claude Code no recibió archivos ni se abrieron sesiones de proveedor.

### Revisión independiente de F0

El revisor de código bloqueó el rango hasta `ce11d21` porque una segunda terminal podía importar el borrador sin revisar. También encontró la ambigüedad de las referencias y el arranque involuntario. En `cbfcf5e` confirmó las tres correcciones y pidió comprobar la llegada del resultado en el último segundo. Se corrigió en `652b464` con un reloj simulado.

### Evidencias reproducibles

- Pasaron 21 pruebas de control, 13 de ciclo, 16 de terminales y 12 de taller en `cbfcf5e`. Se repitió el taller en `652b464` con las 13 pruebas, incluida la del último segundo. Las pruebas usan repositorios desechables y comunicaciones simuladas. Se comprobó la ayuda y el rechazo de opciones de los lanzadores de Windows.
- Pasaron la sintaxis de Bash y ocho simulaciones locales del fragmento de control previo. Se permitió continuar con y sin migración en el escenario estable. Se detuvo ante cambio de versión antes o durante la copia, devolución, revocación, error de copia o fallo de lectura. Sin conexión al servidor.
- La comprobación de integración compara el árbol de `git merge-tree --write-tree` con el del candidato. La evidencia de la batería completa en Docker y el dictamen sobre el commit que incluye esta ficha se registran localmente para el rango exacto con `brain.py`. En otra copia hay que repetir las comprobaciones.

## Qué verificar manualmente

Sin acciones en el navegador ni en la base de datos. Para revisar una propuesta seguir el [procedimiento del taller](2026-12-16-02-f0-taller.md#procedimiento-para-codex). Una carpeta temporal separa archivos pero no restringe los permisos del proceso. Ante una interrupción durante la aplicación, inspeccionar los dos archivos y la solicitud antes de continuar.

## Pendientes detectados

F0 queda sin fusionar y sin publicar. Revalidar si cambia la base o el candidato, incluida una eventual fusión. La autorización de alto riesgo corresponde a Enric. No se ha comprobado producción ni se ha iniciado F1. La consulta histórica F0-001 sobre `240b7aa` se conserva sin atribuir una respuesta a Claude.
