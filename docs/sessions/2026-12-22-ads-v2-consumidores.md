# Ads v2: consumidores estadísticos y comprobación de cifras

Continuación de ADS-V2-D2-FECHAS fase 2/intento 2, base `040bb2b0df9c477c17318b61309b731723fcae38`. Se adelantan consumidores de fase 3 dentro del alcance autorizado. Opus 5.6 propone por archivos disjuntos; Codex revisa, corrige e integra. Sin publicación ni llamadas a cuentas reales.

## Cambios comprobados

- Planificación usa ventanas maduras en productores, términos, revisiones y comparación sectorial. GA4 conserva 28 días mediante intervalo personalizado. Las fotografías estructurales no reciben fechas estadísticas ficticias. La comparación propia usa el intervalo guardado de la referencia sectorial, incluso antigua; descarta referencias inmaduras o que cambien al normalizarlas.
- El lote de términos usa 30 días maduros; se mantienen las protecciones históricas y la vigilancia operativa reciente. La integración distingue un término aún inmaduro del mismo término tres días después.
- El detector de rendimiento mantiene sus cuatro semanas y siete días de atribución. Exige extremos exactos de cuota y conserva respaldo diario ponderado; no usa una fotografía de otras fechas. No se altera el detector horario, que ya exigía ese margen.
- Informe no afirma cumplimiento contra una línea base o estimación provisional. Los borradores humanos guardados permanecen intactos.
- Resumen semanal conserva semana natural para incidencias y cambios; sus cifras usan días maduros locales y se comparan con los mismos días de la semana anterior. Huecos de cobertura producen datos pendientes, nunca ceros ni cuentas tranquilas.

## Evidencia local

Pruebas Docker: residual 105 aprobadas; cuota del detector en base aislada 1 aprobada; planificación, revisiones, cuota y UI de planificación 92 aprobadas tras corregir comparación sectorial. Semana: 9 pruebas con PostgreSQL aislado y 14 puras aprobadas. El primer intento semanal detectó una importación omitida, corregida antes de repetir. TypeScript terminó con salida 0 para el incremento semanal. Revisión independiente aprobó residual y semana por separado; no acredita el rediseño completo.

Navegador real en aplicación Next aislada, con tenant ficticio y red externa cerrada: fixture de 72 conversiones anteriores y 58 actuales, con centinelas inmaduros de 999. Cartera, Resumen, Rendimiento/Campañas y Por qué coinciden en 58 conversiones para 20 noviembre–19 diciembre; las vistas comparativas muestran 72 → 58 y −19 %. Campañas muestra 300 EUR y 5,17 EUR de CPL. La cuenta sin cobertura aparece sin cifras en Cartera. Selector de 30 a 90 días cambia URL y rango.

El navegador reveló dos defectos adicionales: Cartera afirmaba que ninguna cuenta salía de banda con todas sin datos; Campañas sumaba 60 días disponibles como si fueran los 90 solicitados. Ambos están corregidos. Repetición visual en navegador: Campañas muestra «60 de 90 días completos», conserva la campaña sin inventar sus cifras y bloquea los cambios por fila; al seleccionar 30 días vuelve a mostrar 300 EUR, 58 conversiones y 5,17 EUR de CPL. Queda repetir visualmente el mensaje de Cartera.

Cobertura y experto: 95 pruebas aprobadas; Mes: 14 aprobadas, incluidas comparación anterior incompleta y cero cubierto. TypeScript terminó con salida 0 para ese snapshot. Revisor independiente aprobó los cambios. La suite global detectó tres fallos del archivo de escrituras: la fixture elegía una negativa manual al desaparecer del periodo maduro el término reciente esperado; los otros dos fallos eran compatibles con cascada. Se trasladó únicamente la evidencia sintética de ese término tres días atrás, manteniendo el reloj y las palabras clave recientes, y se sustituyó el fallback por aserciones explícitas R1. Los 151 tests del paquete de escrituras y controles asociados pasan; revisión independiente aprobada. Repetición global en curso. No se han cambiado guards de producción para hacer pasar la prueba.

Tras el reinicio de la aplicación se recuperó acceso a Chrome mediante la skill computer-use. El preview responde con su página de inicio de sesión; la sesión del navegador anterior no se ha trasladado. La prueba visual restante no se da por realizada.

Repetición global final del incremento: **4.560 pruebas aprobadas, 202 omitidas, salida 0** (388,16 s), evidencia `ads-v2-d2-global-residual-final.log` en el directorio de artefactos de la sesión. No contiene las propuestas posteriores de churn/guion/margen, todavía sin aplicar. Preview reactivado después: Next indica Ready, con los datos sintéticos conservados.

El preview sufrió falta de memoria al compilar a la vez que TypeScript; el servidor aislado se recuperó al finalizar esa validación. Las comprobaciones pesadas se ejecutan secuencialmente. Las fuentes remotas usan fallback por la red cerrada; no se acredita fidelidad tipográfica completa.

## Pendiente antes de aceptar

Repetir navegador para huecos de Campañas, texto de ritmo y nuevos informes sin objetivo; comprobar cuotas y paquetes expertos sin métricas completas; validar el snapshot final y actualizar el registro con commit real. D2 sigue abierto. Navegación v2, las 19 pantallas y lista §9 global siguen pendientes. No se ha publicado ni verificado producción.

## Fase 3: guion, riesgo y ficha de reunión

Sobre `07049d848121a8a98739053562b4a94601e179ca`, fase 2 aceptada por igualdad de cifras y cobertura comprobadas. Fase 3/intento 3 reservado. Se integran propuestas Opus revisadas: guion mensual maduro con cifra nula si faltan días, riesgo 30/30 con cobertura y estado pendiente propagado al resumen semanal, margen bloqueado ante datos parciales y diagnóstico de reunión desconocido cuando no hay dos periodos completos. El verde no oculta una evaluación pendiente. Ritmo operativo de Cartera y guion rotulado provisional. No cambia la elección de previsión D3.

Codex corrigió firmas, helper de cobertura omitido, propiedad mensual duplicada, tono del indicador y texto vacío que afirmaba normalidad. Las pruebas de reunión usan las ventanas móviles reales, no los meses del cierre. Evidencia: 50 pruebas funcionales y 39 del paquete aislado aprobadas (incluyen 16 puras repetidas entre paquetes); TypeScript salida 0 para el incremento de producción. Se añadió después el control positivo de margen, aprobado en el paquete aislado final. Centinelas inmaduros de 999 conversiones no invierten la señal madura. Revisor independiente aprueba el código; los dos controles adicionales solicitados también pasan. Queda comprobación visual y contraste final de consumidores antes de aceptar fase 3.

El usuario solicita volver al navegador interno. `open_in_codex` acepta la apertura de localhost y devuelve `queued`; no acredita navegación ni sesión iniciada. En esta sesión no está expuesta la herramienta de interacción del navegador interno tras el reinicio. Chrome se pudo abrir, pero se respeta la preferencia actual por el interno. El preview está activo cuando no corre TypeScript/global, con red externa cerrada. Esta limitación no detiene los incrementos independientes de navegación.

## Corrección del intento 4

La batería posterior obtuvo 4.580 pruebas aprobadas, dos fallos y 216 omitidas. Los fallos eran de patrones UX: formateador numérico local en el guion y ayuda de Cartera superior al presupuesto de texto. Se reutiliza `num` y se acorta la ayuda, sin relajar pruebas. La revisión de consumidores detectó además que la ficha de reunión imprimía cifras del mes aun con un hueco interior: ahora conserva fechas y declara cobertura incompleta sin sumas, CPL ni proyección.

Regresión aprobada: 49 pruebas de UX, revisión y catálogo; 41 pruebas del paquete aislado de guion, semana, riesgo y reunión. Los dos casos nuevos demuestran que los datos parciales no alteran la línea pendiente y que un cero con cobertura completa sigue publicándose. Revisión independiente aprobada. TypeScript salida 0 y global posterior con N1: 4.665 aprobadas/218 omitidas, salida 0. Navegador pendiente; fase 3 no aceptada.
