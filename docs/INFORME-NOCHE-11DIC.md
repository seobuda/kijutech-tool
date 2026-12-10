# Informe de la noche del 11 dic 2026 (bloques A-H)

**Rama:** `feature/agencia-autonoma`, unos 110 commits sobre `main`, 252 archivos. **No se ha desplegado nada ni se ha tocado
producción.** Todo lo nuevo viene **apagado** por defecto. Plan y registro de avance: `docs/PLAN-NOCHE-11DIC.md`.

## Resumen en una frase por bloque

| Bloque | Estado | Dónde mirar |
|---|---|---|
| **A. Agencia autónoma, fases 1-4 + tope duro de gasto (G4)** | Hecho y fusionado, apagado | ESTADO §6.106-6.109 · `docs/DISENO-AGENCIA-AUTONOMA.md` |
| **B. Simulación de un mes** | Hecha; encontró 3 fallos del bloque A, ya arreglados | `docs/SIMULACION-MES-AGENCIA.md` · §6.112 |
| **C. Usabilidad con 12 perfiles** | Pruebas, juez Fable y arreglos confirmados fusionados | `docs/ux/PRUEBAS-UX-PERFILES-11DIC.md` · §6.114 |
| **D. Agente de Desarrollo web** | Hecho, apagado y en modo simulado; revisión arreglada | `docs/web/DISENO-AGENTE-WEB.md` · §6.113 |
| **E. Auditoría de seguridad y arreglos [FUERA]** | Hecha y arreglada (A1, A2, M1, M2, M4-M10, bajos) | `docs/AUDITORIA-SEGURIDAD-11DIC.md` · §13 |
| **F. Deuda técnica** | Hecha (zona horaria de Ads, Hoy 40 → 24 consultas, restauración, §16) | §6.111 |
| **G. Vídeos → base de conocimiento** | Construido y probado, sin lanzar | §6.110 |
| **H. Proyectos propios con objetivo** | Base hecha dentro de la fase 4 (objetivos con juez, `is_own`, pasos SEO) | §6.109 |

## Migraciones (todas aditivas, aplicadas en local, ninguna en producción)
0103 fase 1 · 0104 fase 2 · 0105 fase 3 · 0106 fase 4 · 0108 vídeos · **0109 módulo Web** (era la 0102) · **0110 webhook de
Telegram** (era la 0107). Se renumeraron al fusionar para que el `when` sea siempre creciente: Drizzle se salta sin avisar
una migración con un `when` menor que la última aplicada. **Desplegar con `--migrate`.**

## Lo que encontraron las pruebas cruzadas (y ya está arreglado)
- **Las alarmas de la agencia no se abrían nunca** (fecha en SQL a mano) y el mecánico de calidad no agrupaba suspensos.
- El aprendizaje tomaba los plazos vencidos como correcciones humanas.
- En el módulo Web, una propuesta en una web «propia» podía acabar aplicándose en una web de cliente si cambiaba de dueño
  después, decidida por un delegado o por el plazo. Ahora se niega.
- El script de rotación de `AI_ENCRYPTION_KEY` no cubría los secretos del módulo Web (lo detectó la prueba nueva de M9).
- La auditoría estática fallaba al pasarla con el repo montado (recorría `.claude/worktrees` y `.env`).

## Decisiones que te esperan (ordenadas por urgencia)
1. **Qué se despliega.** Recomendación: todo junto en una tanda con `--migrate` (todo va apagado), y luego encender por partes.
2. **Tope de gasto en ráfagas** (bloque B): con la caché de 60 s, 15 llamadas seguidas con tope diario de 3 $ gastaron
   4,50 $. Opciones: (a) dejarlo; (b) contar también las llamadas en curso con un coste estimado (recomendado); (c) sin
   caché cerca del tope.
3. **Naranja de marca** (H-01): el blanco encima da 3,10:1 (mínimo 4,5). Propuesta del juez: `--brand: oklch(0.54 0.19 44)`
   ≈ `#c23800`, 5,46:1; arregla también los enlaces naranjas. En tema oscuro, `text-white` sobre la marca da 2,64:1.
4. **`app/globals.css` y app-shell compartido**: los arreglos de usabilidad tocan esos archivos, que la regla de Ads reserva a
   tu aprobación (verde, rojo y azul con más contraste; enlace «Saltar al contenido»). Si no te gustan, se revierte el commit.
5. **Redirección muda por permisos** (H-03 b): quien entra en una pantalla sin permiso vuelve a Inicio sin mensaje; el
   arreglo de un solo punto está en `lib/auth/permissions.ts` (línea roja).
6. **Seguridad [LOGIN]/[ENRIC]** de `docs/AUDITORIA-SEGURIDAD-11DIC.md`: A3 (arnés demasiado amplio), M3 (¿aprobar correos
   basta con admin o es solo del dueño?), M11, M12, login y Docker; y si se borra `backups/kijutech_dump_20260822.sql`.
7. **M7 recorta autonomía**: tras leer `ficha_cliente` o `encargos_recientes`, los cambios del turno pasan a «con aprobación».
8. **Agencia**: decisiones M3 y M8 del diseño, delegado y correos, exenciones del tope.
9. **Ejecutores humanos en webs de cliente**: hoy se reconoce a los automáticos por su nombre; lo robusto es que el núcleo
   le diga al ejecutor si decidió una persona (cambio de núcleo).

## Lo que solo puedes hacer tú
- **Tras desplegar:** pulsar «Activar webhook» en Sistema → Telegram para rotar el secreto (M1 sigue abierto hasta entonces).
- `bash scripts/run-restore-test.sh` en el servidor (estrena el script nuevo; si no, la próxima pasada es la del 1 ene).
- **Desarrollo web:** token de GitHub de grano fino (Administration + Contents) y token de Cloudflare con Zona y DNS en
  lectura; instalar el plugin en una web WordPress propia de pruebas; decidir Browser Rendering (de pago).
- **Vídeos:** tras desplegar, comprobar que la clave de Gemini es de pago, pulsar «Probar con 5» y revisar esos borradores.
- Fichas del equipo y preguntas de la base de conocimiento.
- Actualizar `CLAUDE.md`: el arnés ya no pregunta al editar esquema y migraciones (desde `5fd153c0`).
- Borrar el enlace espurio `node_modules/node_modules` del PC.
- Comprobar en el navegador Hoy y Cartera de Ads (zona horaria, desbordamiento, colores) antes de desplegar.

## Lo que no se pudo probar
- IA, ClickUp, Telegram, correo, GitHub, Cloudflare y WordPress reales (todo con simuladores).
- En usabilidad: Agentes y Para ti (hace falta un admin de pruebas), Bloc, Encargos y Equipo hoy (sin ClickUp en la copia).
- 2 pruebas de `tests/ads-hallazgos.test.ts` fallan **también en `main`**: sin diagnosticar.

## Entorno que queda en tu PC
- Base `kijutech_ux` en `kijutech_db`: copia saneada usada para las pruebas de usabilidad (sin Telegram, ClickUp ni
  integraciones). Se puede borrar cuando quieras; no la usa nada.
- Backups previos a cada migración en `backups/` (ignorados por git).
- Worktrees de los subagentes en `.claude/worktrees/` (ignorados por la imagen).

## Resultado de las comprobaciones finales
- **Revisión global** (Sonnet sobre `main...feature/agencia-autonoma`): sin graves; 3 medios y 3 bajos que solo aparecían
  al juntar las ramas (vídeos que gastaban intentos al llegar al tope, herramientas Web sin marcar como entrada externa, el
  motor de agentes que solo comprobaba el tope al empezar, aviso doble al dueño, módulo Web apagado que dejaba crear webs
  desde el panel, documentación de autonomía). **Todos arreglados** con su prueba y revisados otra vez por Sonnet.
- **tsc** limpio y **Mapa Visual** OK (31 automatizaciones, 23 tareas, 8 prompts, 46 tablas, 129 pasos en 17 mapas).
- **Batería completa** (162 archivos): **2.271 bien**, 10 mal. Las 10 son ajenas a la noche: 8 de `tests/http.test.ts`
  (necesitan la app arrancada, que no se arranca por el bot real) y 2 de `tests/ads-hallazgos.test.ts` (fallan igual en
  `main`). `deploy.sh` las repetirá con la app levantada.
- Último commit sustantivo: `d1f0901`.
