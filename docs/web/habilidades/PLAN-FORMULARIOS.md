# ¿Llegan los contactos?

Decisión de diseño, 1 ene 2027. Tanda N de [marca entera](PLAN-MARCA-ENTERA.md). Auditada con Fable 5.2: adelante con cambios, todos aceptados y construidos.

## Problema
Un formulario puede dejar de avisar sin que nadie se entere: el correo falla, el destino está mal o el plugin se rompe. El cliente pierde contactos. Hoy Brain solo dice «no hay plugin de correo», que es una sospecha, no una prueba.

## Lo que ya hay
- `/salud` del plugin: qué formularios hay (Contact Form 7, WPForms, Gravity, Fluent, Elementor y Divi), sus campos, páginas y destino oculto («i…@dominio.com»).
- `medicion.contactos`: avisa a la analítica desde el navegador. No sabe si el correo salió.
- Diagnóstico diario (`lib/web/diagnostico`): abre y cierra fallos.
- Correo entrante de Brain (`lib/operaciones/inbound-email.ts`), en `agente@equipo.kijutech.com`.
- Prueba de formularios de Ads (`lib/ads/form-check.ts`): mira sin enviar. Enviar un contacto de prueba es línea roja: entra en el CRM del cliente.

## Tres miradas
| Quién | Propone | Riesgo que ve |
|---|---|---|
| Mantenimiento de WordPress | Escuchar los envíos reales y el resultado de `wp_mail` | Los plugins que mandan el correo después, en segundo plano, no se atan a su formulario |
| Entrega de correo | Un correo de prueba a un buzón nuestro; mirar SPF y DKIM | Llegar a nuestro buzón no demuestra llegar al del cliente |
| Privacidad y cliente | No guardar nada de quien escribe; no enviar contactos falsos | Un texto de error puede llevar direcciones |

## Alternativas
| Alternativa | Qué se pierde | Decisión |
|---|---|---|
| No hacer nada | Se siguen perdiendo contactos en silencio | Descartada |
| Rellenar y enviar el formulario desde fuera | Lo paran los captcha, crea contactos falsos en el CRM y avisa al cliente | Descartada |
| Solo correo de prueba | No ve el formulario ni su destino | Parte de la solución |
| Solo escuchar | En una web con pocos envíos tarda en saberse | Parte de la solución |
| **Escuchar, mirar el destino y probar el correo** | Más piezas | Propuesta |

## Propuesta
1. **Escuchar (plugin 2.3, grupo «medición»).** Por día: envíos aceptados de cada formulario, correos que salieron y correos que fallaron. Solo cuentas y la clase de error (conexión, contraseña, destinatario, otro). Nunca el texto del error, direcciones ni lo escrito. 60 días, 50 formularios, una opción sin carga automática. Se escribe solo cuando hay un envío.
2. **Mirar el destino (Brain, sin plugin nuevo).** Formulario sin destino, destino mal escrito o dominio que no recibe correo (consulta DNS de MX y, si no hay, A).
3. **Probar el correo (plugin 2.3).** Petición firmada que manda un correo con un código a una dirección fija en el propio plugin, nuestra. No admite otra dirección ni otro texto. Una por hora como mucho. Brain reconoce el código al entrar y no lo trata como correo de cliente. Semanal y con un botón.
4. **Fallos que abre:** `web.avisos_fallan` (importante), `web.formulario_sin_destino` (importante), `web.correo_no_llega` (importante), `web.formulario_callado` (aviso: recibía con regularidad y lleva tres veces su intervalo habitual sin nada). Cada uno se cierra solo cuando la causa desaparece.

Sin IA. Coste: 0 $.

## Hipótesis
Con estas tres señales, un formulario que deja de avisar se sabe en menos de 24 horas si hay envíos y en menos de una semana si no los hay, sin crear un solo contacto falso.

## Cambios de la auditoría
1. Un aviso que falla solo cuenta con un error explícito en la misma petición del formulario. Nunca por ausencia. Si otro plugin cambia el envío entero, se dice «no se puede observar».
2. El destino tiene estados: fijo, dinámico, vacío o no avisa a propósito. Solo «vacío» abre fallo. El dominio que no recibe se mira en DNS dos veces y solo con respuesta definitiva.
3. El correo de prueba entra por un puerto del núcleo (`registerInboundProbe`), antes del tope de entrada y sin guardar fila.
4. El código lo genera Brain, vale una vez y caduca en siete días.
5. Se esperan cinco horas y se repite antes de avisar. Además, Brain se escribe a sí mismo antes de culpar a la web.
6. Fuera de esta versión: `web.formulario_callado`, SPF y DKIM, y cuentas por formulario.

## Comprobado en el código de cada plugin
| Plugin | Cómo se reconoce su envío | Estado |
|---|---|---|
| Contact Form 7 | `_wpcf7` | Probado con un envío de verdad en la web de ensayo |
| WPForms | `wpforms[id]` | Visto en su código |
| Fluent Forms | `action=fluentform_submit` | Visto en su código |
| Gravity, Elementor Pro, Divi | `gform_submit`, `elementor_pro_forms_send_form`, `et_pb_contactform_submit` | Sin verificar: son de pago y no están en la web de ensayo |

Si uno no se reconoce, sus avisos no se cuentan: no da falsas alarmas.

## Sin verificar
- Si el buzón recibe `prueba-web@` sin más ajustes: se sabrá con la primera prueba real. Mientras no llegue el control, no se culpa a ninguna web.
- Si el proveedor del correo entrante entrega las cabeceras con el resultado de SPF y DKIM.
- `wp_mail_succeeded` existe desde WordPress 5.9: el plugin pide 6.4.
- Algunos plugins de SMTP cambian `wp_mail` entero y podrían no lanzar esos avisos.
