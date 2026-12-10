# Plan de la noche del 11 dic 2026 (aprobado por Enric a la 1:00)

**Rama base:** `feature/agencia-autonoma` (sale de `main` con los estudios de `docs/investigacion-agentes-mercado`).
**Aprobado:** bloques A a H, el cambio de `Dockerfile.dev` (git, wrangler, Chromium/Playwright), las dependencias que eso
arrastre, leer `C:/astro/kijutech-web` y copiar sus credenciales. Las 4 claves de Keystatic ya se copiaron al `.env`.

## Límites de la noche
- No se despliega ni se toca producción. No se crean repositorios, no se tocan DNS de verdad y no se edita ninguna web real.
- Nada hacia el equipo, los clientes o el dinero. Ninguna migración destructiva. Nada de login ni sesión.
- Las pruebas, en contenedores de un solo uso. La app local, si hace falta, con Telegram en modo simulado (nunca el bot real).
- Construyo con Opus. **Auditorías con un modelo distinto:** Fable para diseño, protocolo y UX; Sonnet para el código
  (`revisor-codigo`).

## Bloques, en orden
- **A. Agencia de humanos y agentes de IA, fases 1 a 4** (`docs/INVESTIGACION-AGENTES-MERCADO.md`, las 15 capacidades).
  Todo apagado por defecto. Fase 1: aprobadores delegados, decisión por defecto al vencer el plazo, alarmas, clases de
  acción, escalera de confianza, resumen matinal, verificar antes de «hecho». Fase 2: evaluador con rúbrica y otro modelo,
  juez por muestreo y ficha de calidad, mecánico de calidad. Fase 3: correcciones a reglas, procedimientos con curador,
  memoria con procedencia. Fase 4: órdenes permanentes y objetivos con juez y tope, tablero entre agentes, presupuesto
  duro y coste por resultado.
- **B. Simulación funcional de un mes de agencia** en el entorno de pruebas, para validar A.
- **C. Pruebas de usabilidad con ~12 perfiles simulados** (niño de 12 años, adulto de software antiguo, joven nativo
  digital, baja visión o daltonismo, móvil con prisa, persona nueva, Eury en Ads…). Tareas reales en la app local con
  capturas y estructura de la página. Cada hallazgo se contrasta con la investigación (Nielsen, ISO 9241-11, WCAG 2.2,
  NN/g niños y mayores, estudios de usuarios simulados con IA). Sin respaldo, queda como hipótesis.
- **D. Agente de Desarrollo web:** webs nuevas con la plantilla Astro, Keystatic y Cloudflare desde Telegram (con
  confirmación), y edición de WordPress sin navegador (protocolo: API, plugin propio o conector oficial). Captura para
  comprobar el resultado. Webs propias primero; las de clientes, con la aprobación de cada cambio.
- **E. Auditoría de seguridad completa con Fable** y arreglos fuera de login y sesión.
- **F. Deuda técnica:** zona horaria de Ads, prueba de restauración, carga de Hoy, §16 de ESTADO.
- **G. Vídeos → base de conocimiento:** construido y probado, sin lanzarlo (`memory: base-conocimiento-plan-11dic`).
- **H. Proyectos propios con objetivo (horizonte):** el jefe orquesta SEO (keyword research, estructura, pilares y
  satélites, enlazado), diseñador (web Astro a revisión de Enric), artículos programados, alta en Search Console y
  Analytics (o tarea humana) y bucle medir-mejorar hasta el objetivo. Reutiliza el módulo SEO. Solo proyectos propios.

## Para mañana (Enric)
- Crear un token de GitHub con permiso para crear repositorios (la sesión de `gh` de su PC no está en ningún archivo).
- Comprobar que el token de Cloudflare de la herramienta puede leer y crear DNS y desplegar Workers.
- Revisar el informe de la noche y decidir qué se despliega.

## Registro de avance
(se va rellenando durante la noche)

- **Investigación WordPress (bloque D), Fable:** `docs/web/INVESTIGACION-EDITAR-WORDPRESS.md`. Recomienda un plugin conector propio (esquema + parche con hash, `Document::save()` de Elementor, copias, purga) más la REST estándar; el MCP Adapter oficial aún no escribe contenido y el MCP de Elementor solo edita V4.
- **Investigación UX con perfiles simulados (bloque C), Fable:** `docs/ux/INVESTIGACION-UX-PERFILES-SIMULADOS.md`. Los usuarios simulados sirven para generar hipótesis, no como datos de comportamiento. Hay 3 capas de evidencia (medida, observada y declarada), 3 pasadas por perfil, un juez de otro modelo y una regla de decisión, con 12 perfiles.
- **Diseño de las fases 1-4 (bloque A), Opus:** `docs/DISENO-AGENCIA-AUTONOMA.md` (f705a050). Prevé 16 tablas aditivas (0102-0105), 8 interruptores `agencia_*` apagados y 17 pasos. Está en auditoría con Fable.
- **Agente de Desarrollo web (bloque D):** en construcción en la rama `feature/agente-web`, contra un simulador de GitHub y Cloudflare.
- **Entorno:** la app local estuvo 3 minutos encendida por error. Se paró sin efectos (no tiene configuración de Telegram); producción sigue recibiendo por webhook sin errores.
- **Auditoría de Fable del diseño:** encontró 4 fallos graves (choque de migración 0102, correos a clientes sin aprobación forzada, «actualizar cliente» que borra, topes de gasto saltables) y 13 medios. Está en `docs/AUDITORIA-DISENO-AGENCIA-AUTONOMA.md` y se incorporó al diseño (3840d482).
- **Fase 1 HECHA** (rama `feature/agencia-fase1`, fusionada en `feature/agencia-autonoma` en c02add95):
  - Incluye clases de acción, confianza por agente, comprobación tras actuar, aprobadores delegados con botones `dl:`, pantalla Aprobaciones, alarmas y resumen matinal. Todo queda tras 4 interruptores apagados.
  - Migración 0103, aplicada solo en local.
  - Pruebas: 27 nuevas y 143 de 145 archivos; `http.test.ts` necesita la app arrancada. El revisor (Sonnet) no dio nada grave y se arreglaron 6 hallazgos.
  - Pendiente: el recorrido Ads → Eury con el simulador de Telegram, y el bloque Seguridad del mapa (está en `lib/auth/`, así que necesita el OK de Enric).
- **Fases 2 (con el tope de gasto G4) y 3:** en construcción en paralelo (migraciones 0104 y 0105).
- **Fases 2 y 3 HECHAS y fusionadas** (07e59966 la fase 3 y 2f762b81 la fase 2):
  - Fase 2: tope duro de gasto G4 (`assertBudget` en todos los puntos con IA y barrera estática), juez de calidad en sombra con otro modelo de Anthropic, mecánico de prompts y pestaña Calidad. Migración 0104.
  - Fase 3: correcciones, reglas versionadas, memoria del agente y pestaña Aprendizaje. Lo que llega de fuera nunca se activa sin persona. Migración 0105.
  - Al fusionar hubo conflictos en las pestañas, ESTADO y el diario de migraciones; se resolvieron conservando ambas partes.
  - Comprobación del conjunto: tsc 0 errores reales (solo tipos generados viejos en `.next/`), mapa OK (29 automatizaciones, 127 pasos) y 183/183 pruebas en 8 archivos.
- **Fase 4 + base del bloque H:** en construcción (migración 0106, marca aditiva `projects.is_own`).
- **Bloque E:** auditoría de seguridad completa con Fable en marcha.
- **Auditoría de seguridad (bloque E), Fable:** `docs/AUDITORIA-SEGURIDAD-11DIC.md`. Sin hallazgos críticos; 3 altos y 12 medios. Los arreglos marcados [FUERA] están en marcha en `fix/seguridad-noche-11dic`; [LOGIN] y [ENRIC] quedan para Enric.
- **Fase 4 + base del bloque H HECHAS y fusionadas** (rama `feature/agencia-fase4`):
  - Objetivos del jefe con turnos en cola, espera por fecha, topes de por vida, por periodo y globales, serie de la métrica, tablero con fechas, órdenes permanentes y pasos SEO del bloque H.
  - Marca `projects.is_own`, que solo pone el dueño; si se cambia el cliente, se quita.
  - Pestaña Objetivos e interruptor `agencia_objetivos` apagado. Migración 0106.
  - Pruebas: 192/192. Escenario simulado «posicionar web propia X» de 7 turnos.
  - Revisor: nada grave, 3 medios arreglados. Fable auditó `is_own` y se cerró el fallo del cambio de cliente.
- **Límite de 5 h a las ~4:30:** cortó la fase 4 y el bloque G; se retomaron sin perder trabajo.
- **Bloque G HECHO y fusionado, SIN lanzar** (rama `feature/videos-conocimiento`):
  - Vídeo de ClickUp → transcripción con Gemini (acepta .mov y mp4 tal cual; la imagen no tiene ffmpeg) → Haiku lo ordena → borrador «Pendiente de revisar». Nunca publica.
  - Interruptor `kb_videos` apagado, botón «Probar con 5». Coste estimado de los ~59 vídeos: unos 3,7 $ (precios sin verificar).
  - Migración 0108.
  - Al fusionar se añadió `assertBudget` a la transcripción y la sección de ESTADO pasó a §6.110. Tsc limpio, mapa OK y 163/163 pruebas en 7 archivos.
- **Bloque F HECHO y fusionado** (rama `fix/deuda-noche-11dic`, sin migración):
  - Zona horaria de cada cuenta en Cartera y «Últimos 7 días» de Hoy (solo en «últimos N días»; los meses naturales siguen con fechas comunes).
  - Hoy: 40 → 24 consultas por carga, con el mismo resultado exigido por prueba.
  - Prueba de restauración: no estaba rota (ok en producción el 3 dic); guarda nueva contra los tres fallos de diciembre. Falta que Enric la relance en el servidor.
  - §16 de ESTADO revisada contra el código. Su sección pasó a §6.111 al fusionar.
  - Revisor (Fable): sin graves; 1 medio y 3 bajos arreglados. Tras fusionar: tsc limpio, mapa OK, 186/186 pruebas en 8 archivos.
  - Sin diagnosticar: 2 fallos de `tests/ads-hallazgos.test.ts` que **también fallan en `main`**.
- **Bloque D HECHO y fusionado, apagado y en modo simulado** (rama `feature/agente-web`):
  - Módulo `lib/web`: webs Astro + Keystatic + Cloudflare desde Telegram (siempre con aprobación) y plugin conector propio de WordPress (HMAC, parches de Elementor/Divi/Gutenberg con copia previa, verificación por HTML). Pantalla Clientes → Webs gestionadas.
  - Migración renumerada de 0102 a **0109** (when 1800000000000) al fusionar; sección de ESTADO §6.113.
  - No añadió Chromium a la imagen: la verificación es solo por HTML.
  - Revisión final de Sonnet (`docs/web/REVISION-SONNET-AGENTE-WEB.md`): sin graves, 4 medios; los arregla el mismo agente en `fix/web-revision`.
  - La auditoría estática se salta ahora `.claude/worktrees` y `.env` (lo mismo que `.dockerignore`); con el repo montado fallaba por copias antiguas.
  - Tras fusionar: tsc limpio, mapa OK, 250 pruebas bien en 13 archivos + auditoría 21/21.
- **Bloque B HECHO y fusionado** (rama `test/simulacion-mes-agencia`, sin migración):
  - 30 días simulados con la agencia encendida frente a un control apagado; ninguna invariante falló.
  - Encontró y arregló 3 fallos del bloque A: **las alarmas de la agencia no se abrían nunca**, el mecánico de calidad no agrupaba suspensos y el aprendizaje tomaba los plazos vencidos como correcciones humanas.
  - Para Enric: el tope duro deja pasar ráfagas (15 de 15 llamadas con tope de 3 $ → 4,50 $) por la caché de 60 s.
  - Tras fusionar: tsc limpio, mapa OK, 125/125 pruebas en 7 archivos.
- **Arreglos de la revisión del módulo Web fusionados** (`fix/web-revision`): los 4 medios, los bajos y los dos «si da tiempo». 165/165 pruebas. Queda para Enric: que el núcleo diga al ejecutor si decidió una persona (hoy se reconoce a los automáticos por su nombre).
- **Bloque C HECHO (pruebas y juez); arreglos en marcha** (`fix/ux-perfiles-11dic`):
  - App aislada en `127.0.0.1:3100` (contenedor `kijutech_ux`, copia `kijutech_ux` sin Telegram, ClickUp ni integraciones, otra clave de cifrado, `APP_ROLE=web`).
  - 12 perfiles, 26 tareas, 24 hallazgos en `docs/ux/PRUEBAS-UX-PERFILES-11DIC.md`; juez Fable: ningún falso positivo completo, causas corregidas en H-02 y H-06, H-03 partido en dos, H-07 subido y H-08 bajado a hipótesis.
  - Para Enric: H-01, el naranja de marca, no llega al contraste mínimo (3,10:1); el juez propone `oklch(0.54 0.19 44)` (5,46:1). La redirección muda por permisos (H-03 b) está en `lib/auth/permissions.ts`, que es línea roja.
  - Sin probar: Agentes y Para ti (hace falta un admin de pruebas en la copia), Bloc, Encargos y Equipo hoy (sin ClickUp).
- **Bloque E fusionado** (`fix/seguridad-noche-11dic`): migración renumerada de 0107 a **0110**; la prueba nueva de M9 destapó que el script de rotación no cubría los secretos del módulo Web (arreglado al fusionar). 311 pruebas en 14 archivos.
- **Arreglos de usabilidad del bloque C fusionados** (`fix/ux-perfiles-11dic`): tocan `globals.css` y el app-shell; pendientes del OK de Enric antes de `main`.
- **Revisión global de Sonnet** sobre toda la noche: sin graves; 3 medios y 3 bajos de interacción entre ramas, **arreglados** (`fix/revision-global-noche`).
- **Cierre:** batería completa 2.271 bien y 10 mal, todas ajenas (8 de http sin la app arrancada y 2 de ads-hallazgos, que fallan igual en `main`). Informe para Enric: `docs/INFORME-NOCHE-11DIC.md`. Documento de sesión: `docs/sessions/2026-12-11-11-noche-agencia-autonoma-cierre.md`. Nada desplegado.
