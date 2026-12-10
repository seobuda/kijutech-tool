# Agente de Desarrollo web: diseño y decisiones

**Fecha:** 11 dic 2026 (bloque D del plan de la noche). **Rama:** `feature/agente-web`. **Estado:** construido y probado
contra un simulador. **Apagado** de serie y en **modo simulado**: hoy no hay token de GitHub y no se llamó a la API real de
GitHub ni a la de Cloudflare en ningún momento.

## Qué hace

1. **Webs nuevas con la plantilla** (Astro + Keystatic + Cloudflare, repo `seobuda/kijutech-web`), pedidas por Telegram
   («hazme una landing de fisioterapia en fisio.kijutech.com») o desde el panel (Clientes → Webs gestionadas). El agente
   propone, una persona aprueba con un botón y entonces:
   - mira la zona y el DNS sin borrar nada;
   - crea un repositorio privado desde la plantilla;
   - ajusta el dominio (`astro.config.mjs`), el repositorio (`keystatic.config.ts`), el Worker y el dominio propio
     (`wrangler.jsonc`) y los textos base (`src/content/*.json`);
   - deja el despliegue y Keystatic como tareas humanas con sus pasos;
   - responde con la URL de la web y la de `/keystatic`.
2. **Editar WordPress sin navegador** con un plugin propio, Kijutech Connector (`integrations/wordpress-connector/`):
   - lee los textos editables de una página (Elementor, Divi 4, Divi 5 y Gutenberg);
   - simula el parche en la propia web y después lo aplica, con copia previa y purga de caché;
   - comprueba el cambio descargando la página;
   - permite restaurar una copia.

## Líneas rojas y permisos

- **Crear una web nunca es autónomo**:
  - la propuesta se marca como «entrada no fiable», así que el modo autónomo pasa a «aprobación»;
  - además, el ejecutor rechaza cuando quien ejecuta es el propio agente (`Agente (…)`).
- **En webs de clientes, cada parche y cada restauración necesitan aprobación humana explícita**, se haya configurado lo
  que se haya configurado. Hay dos capas:
  - la propuesta forzada a aprobación;
  - `executorAllowed()` en el ejecutor y en `applyPatchVerified`.
- **En webs propias** manda el ajuste de autonomía de la herramienta (Agentes → herramientas). Por defecto es «aprobación».
- **Permisos en el panel**:
  - `edit`: registrar y editar webs, leer, simular, probar el conector, y crear o cambiar una web propia;
  - `admin`: ajustes, tokens, clave del conector, borrar, y crear o cambiar una web de cliente.
  - En el panel, el clic es la aprobación y queda como autor en `web_operations`.
- **Sin tocar el DNS existente**:
  - Cloudflare se usa en lectura (zonas, registros, dominios de Workers);
  - si el nombre ya tiene A, AAAA, CNAME o NS, no se usa;
  - el correo (MX, SPF, DKIM, DMARC) se lista y nunca se toca;
  - el dominio propio lo engancha `wrangler deploy` con `custom_domain`.
- **Secretos**:
  - tokens cifrados (AES-256-GCM) en `web_credentials` (del módulo, no en `agt_integrations`: un módulo no importa a otro);
  - en el navegador solo se ven enmascarados;
  - el secreto del conector se enseña una vez.
- La conexión WordPress del núcleo (`lib/core/connections-rules.ts`, solo rol colaborador) **no se ha tocado**: el conector
  es una vía aparte.

## Decisión 1: vía de despliegue de las webs nuevas

**Problema.** Desplegar cada web nueva sin compilar en nuestro servidor (2 vCPU que ya llevan la app y la base de datos).

**Tres puntos de vista**
- **Arquitecto:** que compile quien ya compila. El RUNBOOK de la plantilla ya usa Workers Builds de Cloudflare: cada push
  a `main` compila y despliega. Repetir el mismo camino evita una segunda forma de desplegar.
- **Seguridad y costes:**
  - Un repositorio de cliente puede tener editores del cliente (Keystatic escribe en él). Cualquier secreto de Cloudflare
    guardado en ese repositorio (GitHub Actions) se puede sacar con un workflow modificado.
  - Cifrar el secreto para la API de GitHub exige la «sealed box» de libsodium, que es una dependencia nueva (línea roja).
  - Workers Builds no deja ningún secreto en el repositorio.
- **Operaciones de agencia:** que la persona que la pide no tenga que tocar nada salvo lo inevitable. Lo inevitable hoy es
  conectar el repositorio a Workers Builds (una vez por web) y la GitHub App de Keystatic.

**Alternativas**

| Alternativa | Coste | Riesgo | Esfuerzo | Qué se pierde |
|---|---|---|---|---|
| **A. Workers Builds de Cloudflare** (elegida) | Incluido en el plan de Workers (sin verificar el límite de minutos de build) | Bajo: sin secretos en el repo | Bajo | Conectarlo por API está sin verificar: hoy es una tarea humana de 5 pasos |
| B. GitHub Actions + `wrangler deploy` con secreto en el repo | Minutos de Actions | **Alto** en repos de clientes (robo del token) | Medio + libsodium (dependencia nueva) | Seguridad |
| C. Compilar en nuestro servidor y subir con la API de Workers | CPU y RAM del servidor | Medio: build de Astro en la máquina de producción | Alto | Capacidad del servidor y aislamiento |
| D. No automatizar (todo a mano) | Tiempo de persona | Bajo | Nulo | El objetivo del bloque |

**Hipótesis:** «A cumple el objetivo con el menor riesgo; lo que no se puede automatizar se convierte en tarea humana clara».

Cuestionada tres veces:
1. **¿Cumple el objetivo final?** Sí en lo que importa (repositorio, archivos, dominio, URL). La conexión de Builds está
   preparada en `cloudflareConnectBuilds()` detrás del ajuste `buildsApi`, apagado y sin columna todavía. Cuando se
   compruebe con una cuenta real, desaparece la tarea humana.
2. **¿Coste oculto a semanas vista?** El límite de builds del plan y que la API de Workers Builds cambie (está en beta,
   sin verificar). Mitigación: la vía manual siempre funciona y el paso es idempotente.
3. **¿Algo que ya tenemos y no usamos?** Sí: la plantilla ya trae `wrangler.jsonc` con `routes` + `custom_domain`, y eso
   evita crear registros DNS a mano. Se reutiliza.

**Sin verificar** (no se afirma como hecho):
- los endpoints de Workers Builds (`/builds/repos/connections`, `/builds/triggers`) y sus permisos de token;
- el límite de minutos de build del plan;
- que `custom_domain` no choque con un registro existente. Por eso, si hay A, AAAA o CNAME, se para antes.

## Decisión 2: cómo editar WordPress

Se parte de `docs/web/INVESTIGACION-EDITAR-WORDPRESS.md`.

**Tres puntos de vista**
- **Especialista en WordPress:**
  - Elementor guarda en `_elementor_data` (JSON) y regenera el CSS. Escribir el meta a mano rompe el CSS y la caché.
    Lo correcto es `Document::save()`.
  - Divi 4 usa shortcodes (parser propio); Divi 5 y Gutenberg usan bloques (`parse_blocks` y `serialize_blocks`).
- **Seguridad:**
  - nunca una cuenta de administrador ni contraseñas de aplicación con todos los permisos;
  - nunca un endpoint que ejecute PHP o SQL;
  - firma de cada petición con caducidad y nonce de un uso.
- **Quien aprueba:** ver exactamente qué texto cambia (antes y después) y poder deshacer.

**Alternativas**
- **A. Plugin propio mínimo con REST firmado** (elegida):
  - lista blanca de rutas, rol a medida, copia previa, `Document::save()` y purga de caché;
  - coste: mantener un plugin pequeño;
  - riesgo: bajo.
- **B. API REST estándar de WordPress con contraseña de aplicación:** no ve `_elementor_data` (meta protegido), no
  regenera el CSS y da permisos amplios. **Descartada.**
- **C. Navegador automatizado (Playwright) en el editor visual:** frágil, lento y con Chromium en la imagen (prohibido
  esta noche). **Descartada** para escribir.
- **D. La conexión WordPress del núcleo (rol colaborador):** sirve para borradores, no para editar páginas publicadas. No
  se debilita su guard. **Se mantiene para lo suyo.**

**Hipótesis:** «A es la única que edita los cuatro maquetadores sin romper el CSS y sin dar permisos de más».

Cuestionada tres veces:
1. **¿Y si el plugin tiene un fallo?** Hay varias capas:
   - rol sin `unfiltered_html`, con el que se niega si el usuario es administrador;
   - HTML saneado con `wp_kses` y URLs filtradas;
   - el hash previo impide pisar ediciones;
   - copia de seguridad antes de cada cambio;
   - el modo «solo lectura» en los ajustes.
2. **¿Paridad entre la referencia en TypeScript y el PHP?** El vector HMAC es común y hay una prueba de paridad en PHP
   (`tests/parity.php`, Elementor y Divi 4, con los mismos datos que las pruebas de TypeScript). Gutenberg y Divi 5 dependen
   de `parse_blocks`, que solo existe dentro de WordPress: **sin probar en un WordPress real**.
3. **¿Cachés?** Se purga en este orden: Elementor, Divi, WP Rocket, LiteSpeed, W3TC, WP Super Cache, SiteGround y la caché
   de objetos. Las llamadas de LiteSpeed, W3TC, Super Cache, SiteGround y `ET_Core_PageResource` están **sin verificar** en
   su documentación. Si alguna no purga, la verificación lo detecta (aviso).

## Decisión 3: verificación tras el cambio

**Tres puntos de vista**
- **Calidad:** comprobar lo que ve el visitante, no lo que dice la base de datos.
- **Costes:** nada de navegadores en la imagen esta noche; el servidor es pequeño.
- **Producto:** un «hecho» falso es peor que un «no lo he podido comprobar».

**Alternativas**
- **A. Solo HTML** (elegida ahora). Se descarga la página saltando la caché y se comprueba que:
  - el texto nuevo está;
  - el viejo no;
  - las hojas de estilo responden 200 con contenido (mirar solo `?ver=` daba falsos positivos).
  
  Coste cero. No detecta roturas visuales.
- **B. Cloudflare Browser Rendering** (captura y comparación):
  - sin Chromium en nuestro servidor;
  - es un servicio de pago o con cuota, así que activarlo es línea roja (pide a Enric);
  - queda para la fase 2.
- **C. Playwright en el contenedor:** Chromium en la imagen (unos 400 MB y RAM). Prohibido esta noche y caro para un
  servidor de 2 vCPU.
- **D. No verificar:** inaceptable (falsos «hecho»).

**Hipótesis:** «A detecta los fallos frecuentes (caché sin purgar, texto que no se guardó, CSS roto) y B se añade cuando
Enric lo apruebe».

Cuestionada tres veces:
1. **¿Y el contenido que se pinta con JavaScript?** A no lo ve. Elementor, Divi y Gutenberg pintan el texto en el HTML del
   servidor, así que el riesgo es bajo.
2. **¿Una caché de CDN por delante?** Se añade un parámetro que salta la caché (`cacheBust`) y la cabecera `no-cache`. Si
   aun así está vieja, queda «aviso».
3. **¿Algo que ya tengamos?** La lectura web segura del núcleo (`fetchPublic`, que bloquea redes privadas) se reutiliza.

## Auditoría independiente (Fable, revisor de código, 11 dic 2026)

Hecha con un modelo distinto del que construyó (Opus), con el encargo de buscar fallos. Resultado: **bloquear hasta
arreglar dos fallos altos**. Los dos están arreglados, igual que los medios y los bajos.

**Altos**
1. **Un editor podía pasar una web de cliente a «propia»** y sacarla de la línea roja.
   - Ahora cambiar de quién es una web, o su cliente, lo hace solo un admin.
   - Prueba nueva en `tests/seguridad.test.ts`.
2. **WordPress filtra con kses toda la página al guardar** (el usuario del conector no tiene `unfiltered_html`).
   - Cambiar un titular habría borrado iframes, formularios o scripts del resto de la página.
   - Ahora el plugin comprueba antes si el filtro quitaría algo (`would_lose_markup`). Si es así, niega el parche y la
     restauración con un mensaje claro: «hay que cambiarla a mano».
   - En la decisión 2, «rol sin `unfiltered_html`» pasa a contarse también como riesgo, no solo como protección.
   - **Sin probar en un WordPress real.**

**Medios**
- Leer el esquema marca el turno como entrada no fiable, y los datos van delimitados.
- La tarjeta de aprobación enseña todos los cambios enteros (máximo 12 por propuesta y 600 caracteres por texto) y los
  enlaces nuevos.
- El estado de una creación en modo simulado ya no se reutiliza en modo real.

**Bajos**
- Los textos de parche y restauración dicen «MODO SIMULADO».
- El nonce se gasta con un `INSERT IGNORE` atómico.
- El formulario propone «cliente» por defecto.

**Anotado sin cambiar** (es código del núcleo, fuera de este bloque): la aprobación desde «Para ti» pide ser el dueño de
la bandeja con `edit`, no `admin`. Hoy coinciden (el dueño es el super_admin), pero no es la misma regla que el panel.

## Piezas

- **Datos y conexiones:**
  - `lib/web/store.ts`: ajustes, tokens, webs y operaciones;
  - `lib/web/service.ts`: operaciones con efectos y verificación;
  - `lib/web/register.ts`: herramientas y ejecutores.
- **Reglas puras con pruebas:**
  - `lib/web/rules.ts`: DNS, parches de archivos, línea roja y verificación;
  - `lib/web/page-schema.ts`: esquema y parches de Elementor, Divi y Gutenberg;
  - `lib/web/hmac.ts`.
- **Clientes externos:**
  - `lib/web/github.ts`;
  - `lib/web/cloudflare.ts` (lectura, más Builds sin verificar);
  - `lib/web/connector.ts`;
  - `lib/web/http.ts`.
- **Creación y simulador:**
  - `lib/web/provision.ts`: creación idempotente;
  - `lib/web/sim.ts`: simulador de GitHub, Cloudflare y WordPress.
- **Panel y agente:**
  - `app/(dashboard)/dashboard/webs/`;
  - agente «Desarrollador web» (`desarrollador_web`), apagado, en el departamento «Desarrollo web».
- **Base de datos:** tablas `web_settings`, `web_credentials`, `web_sites` y `web_operations` (migración 0109, antes 0102).
