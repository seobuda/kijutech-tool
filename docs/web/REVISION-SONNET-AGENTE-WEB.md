# Revisión final del módulo Web (revisor-codigo, Sonnet, 11 dic 2026)

**Alcance:** `git diff main...feature/agente-web` (7 commits, 48 ficheros), solo lectura, sin ejecutar pruebas.
**Veredicto:** APROBAR CON CAMBIOS. Ningún fallo grave probado; 4 medios que arreglar antes de pasar de simulado a real.

## Lo que está bien
- HMAC con `timingSafeEqual` / `hash_equals`; la firma se comprueba antes de gastar el nonce; nonce atómico (`INSERT IGNORE`);
  ventana coherente con la limpieza.
- Las 16 acciones de `lib/web/actions.ts` tienen guard y no exportan funciones internas.
- Secretos cifrados que no llegan al navegador (`page.tsx` solo pasa `hasConnector` / `keyId`).
- Sin imports entre módulos, tablas `web_*`, sin llamadas a IA. Cloudflare solo en lectura (nunca escribe DNS).
- Todas las rutas REST del plugin con `permission_callback`.
- Crear una web siempre pide aprobación (`forceApproval`; `execCreate` rechaza al agente).

## Hallazgos

| Gravedad | Dónde | Problema | Escenario | Arreglo propuesto |
|---|---|---|---|---|
| medio | `lib/web/rules.ts:144-146`; `register.ts:272-290`; `service.ts:151,196` | `executorAllowed` solo bloquea si quien ejecuta empieza por «Agente (». El motor también ejecuta con «Plazo vencido» y con delegados; `execPatch` / `execRestore` no comparan la propiedad con la del momento de proponer. | Propuesta sobre una web «propia» (delegable); un admin la pasa a «cliente»; la decide un delegado o el plazo y se aplica en la web de cliente sin admin. | Guardar la propiedad en la propuesta y rechazar si cambió o es de cliente; lista blanca de ejecutores (solo humano identificado). |
| medio | `lib/web/service.ts:149-172` | `applyPatchVerified` devuelve `ok: true` aunque la verificación falle (solo estado «aviso»), sin restaurar. | El ejecutor dice «Hecho» y la página no muestra el texto. | Devolver `ok: verify.ok` o «aplicado con avisos» y ofrecer restaurar con la copia. |
| medio | `lib/web/rules.ts:219-235` | `checkChange` trata una URL como texto visible. | En campos `link.url`, `image.url`, `href` siempre sale «No aparece el texto nuevo»: falso aviso constante. | Para URL buscar en `href` / `src`; añadir el tipo de campo a `PatchChange`. |
| medio | `class-schema.php:61-72,413,454`; `page-schema.ts:51-66`; `register.ts:202-205` | `sanitize_html` solo deja `<a href>` y etiquetas sin atributos (más estricto que kses); el campo editor se reescribe entero; `would_lose_markup` mide kses, no este filtro; la tarjeta muestra texto plano. | Cambiar una palabra en un widget con `<a target rel class>`, `<img>` o `<span style>` borra esos atributos y el aprobador no lo ve. | Comparar etiquetas y atributos antes y después y avisar en la tarjeta, o ampliar lo permitido. |
| bajo | `provision.ts:80-90,143-157`; `rules.ts:60-83` | El DNS solo se mira al crear; el enganche real lo hace `wrangler deploy` más tarde. Sin verificar que Cloudflare se niegue con un registro existente. | Alguien crea un registro entre el alta y el primer build. | Repetir `checkDomainDns` al comprobar el despliegue; verificar wrangler en una cuenta de pruebas. |
| bajo | `page-schema.ts:460-462`; `register.ts:153` | `compactSchema` no escapa el texto dentro de `<datos_web>`. | Un texto con `</datos_web>` cierra el delimitador (mitigado por entrada no fiable y aprobación forzada). | Escapar cada nodo. |
| bajo | `rules.ts:92-97` | `patchKeystaticConfig` usa `String.replace` con la marca sin escapar `$` ni saltos de línea. | «Clínica $'Sana» rompe `keystatic.config.ts`. | Reemplazo con función y quitar caracteres de control. |
| bajo | `rules.ts:109-114` | `patchWrangler` sustituye el último `}`; con coma final o comentario queda inválido y dice cambiado. | Dominio sin enganchar con el paso en verde. | Comprobar que `routes` existe tras parchear. |
| bajo | `service.ts:149-175` | Tras un parche correcto, un fallo en la purga o en el registro sale como error. | Página cambiada sin fila en `web_operations`. | try/catch posterior y registrar siempre. |
| bajo | `service.ts:159-161,200-203`; `actions.ts:223-224,247-248` | Se pasa `e.message` del conector al usuario sin `publicError`. | Filtración de detalle. | `publicError` o mensajes propios. |
| bajo | `service.ts:51,75`; `provision.ts:96` | `runProvision` sin candado. | Doble aprobación: el segundo pisa el estado del primero. | Candado por sitio. |
| bajo | `class-rest.php:87-114`; `class-pages.php:40-57` | Sin bloqueo entre validar el hash, copiar y guardar. | Dos parches a la vez pierden una copia; un guardado humano en medio se sobrescribe. | Volver a comprobar el hash antes de guardar; serializar. |
| bajo | `actions.ts:29,114-127` | Un editor puede cambiar el dominio de una web de cliente y crear webs «propias» con dominio de cliente; `clientId` no se valida contra el tenant. | Se esquiva la regla de admin. | Dominio y cliente de una web con conector, solo admin; validar `clientId`. |
| bajo | migración 0102 | `when` menor que el de las 0103-0108. | Drizzle la omitiría sin error. | Ya resuelto: renumerada a 0109 (`when` 1800000000000) al fusionar. |

**Notas:** `fetchPublic` reenvía las cabeceras `X-Kiju-*` en redirecciones GET, también a http y a otros dominios (solo lecturas
firmadas, ventana de 5 min). Con `read_only`, `/cache/purgar` sigue activo (inocuo).

**No comprobado por el revisor:** pruebas; si `wrangler deploy` sobrescribe DNS existentes; el comportamiento real de
`Document::save` de Elementor y de `wp_kses`; que `proposeOrRun` respete siempre `delegable: false` en propuestas no fiables.
