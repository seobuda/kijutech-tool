# Pruebas de Google Ads · 18 de diciembre

Las 65 prácticas tienen ejemplos ficticios. El alta pausada se comprobó por separado. Ninguna fila acredita un cambio aplicado ni un ahorro. 25 ejemplos se validaron en la copia y dos en una campaña original pausada. Hay 8 guías humanas y 30 exclusiones adicionales.

Google aceptó en modo de validación las 13 instrucciones sin aplicarlas. El lote reproduce formas de cambio de nueve prácticas. Siete instrucciones forman un único horario y una agrupa presencia y redes. No verifica que existan motivos para recomendar esos cambios. Las condiciones de la última columna son las de los ejemplos, pendientes de contrastar con cada cliente.

Google aceptó también el lote de dispositivos (24 a 26). Se comprobaron los tres criterios originales en la copia después de validar. Las repeticiones del mismo lote cuentan una sola vez.

Google aceptó las 21 instrucciones de horarios, zonas y pujas (2, 3, 6, 9, 10 y 40). En total, 18 técnicas tienen ejemplos de cambios aceptados en modo de validación. Ninguna de las 18 se aplicó. La relectura de la copia devuelve cero palabras positivas, anuncios y ubicaciones.

## Relectura y retirada verificadas · 18 de diciembre

Tras recuperar OAuth del laboratorio se verificó la misma copia pausada y se protegieron las tres originales. La práctica 29 validó example.org. Google rechazó la categoría 8 en la 30 con INVALID_MOBILE_APP_CATEGORY. La consulta de mobile_app_category_constant identificó 60008 (Games). Se corrigieron la plantilla y la presentación y Google la aceptó sin aplicarla.

Se crearon en la copia dos ubicaciones y dos palabras de frase pausadas. Google aceptó cinco instrucciones en modo de validación (8, 11, 20, 21 y 45). La 20 comprueba una petición de pausa sobre una palabra ya pausada. La 21 comprueba el alta exacta, sin retirar la palabra anterior. Solo se retiraron los cuatro recursos del recibo. La lectura posterior encontró cuatro campañas pausadas, tres originales protegidas y cero ubicaciones, palabras y anuncios en la copia. El registro conserva un alta de copia, un alta de recursos y una retirada aplicadas.

Van 27 prácticas con ejemplos aceptados por la API, 8 guías humanas y 30 exclusiones. Las 27 validaciones no acreditan aplicación, eficacia ni disponibilidad de 27 botones de ejecución general.

- 47 exige tres anuncios habilitados en el mismo grupo para que queden al menos dos. No se crearon ni activaron anuncios para forzar esa condición.
- 57 genera una variante pausada. Requiere texto revisado, URL actual y nueva distinta con dominio autorizado. La página de la escuela devolvió HTTP 200 y ofrecía la primera clase gratuita.

[Doce funciones y sus límites](2026-12-17-ads-65.md#doce-funciones-y-sus-límites)

| Nº | Práctica | Alcance del ensayo | Precaución del ejemplo |
|---:|---|---|---|
| 1 | Excluir franja de madrugada | Forma validada en lote | Bloquear si llegan formularios, faltan datos maduros o hay horarios pendientes de revisión |
| 2 | Excluir franja horaria cara | Forma validada en lote | Bloquear si la franja excluida coincide con el horario de atención declarado por el cliente |
| 3 | Excluir día de la semana | Forma validada en lote | Bloquear si el día excluido es el único con servicio de urgencias configurado |
| 4 | Ajustar horario de recurso de llamada | Guía humana | Bloquear si el horario de atención del cliente no está registrado en la ficha del piloto |
| 5 | Alinear horario con atención al cliente | Horario de atención: requiere confirmación del cliente | Bloquear si la campaña incluye conversiones de formulario válidas fuera de horario |
| 6 | Ajustar puja por franja horaria | Forma validada en lote | Bloquear si el ajuste supera ±20% o la estrategia es automatizada sin ajustes horarios |
| 7 | Segmentar solo presencia física | Forma validada en lote | Bloquear si la campaña es de turismo o reservas a distancia marcada como excepción |
| 8 | Retirar localidad segmentada | Forma validada en laboratorio | Bloquear si la localidad retirada es la única segmentada de la campaña |
| 9 | Excluir zona geográfica | Forma validada en lote | Bloquear si la zona excluida se solapa con una zona segmentada activa |
| 10 | Añadir zona geográfica | Forma validada en lote | Bloquear si la zona nueva no figura en el área de servicio confirmada por el cliente |
| 11 | Ajustar puja geográfica | Forma validada en laboratorio | Bloquear si el ajuste supera ±20% o ya hubo ajuste geográfico en los últimos 14 días |
| 12 | Añadir negativas geográficas | Negativas geográficas compartidas: afectan fuera de la copia | Bloquear si la negativa coincide con una ubicación segmentada de la campaña |
| 13 | Añadir negativa de concordancia exacta | Forma validada en lote | Bloquear si la negativa bloquearía alguna palabra clave positiva activa |
| 14 | Añadir negativa de concordancia de frase | Forma validada en lote | Bloquear si alguna positiva activa contiene la palabra "curso" |
| 15 | Excluir un término con gasto repentino | Forma validada en lote | Bloquear si el término tiene alguna conversión registrada en los últimos 30 días |
| 16 | Aplicar lote de negativas | Listas de negativas compartidas: afectan fuera de la copia | Bloquear si el lote supera 25 términos o alguno choca con positivas activas |
| 17 | Deshacer negativas propias | Listas de negativas compartidas: afectan fuera de la copia | Bloquear si alguna negativa del lote no fue creada por el piloto según el historial |
| 18 | Retirar negativa ajena | Listas de negativas compartidas: afectan fuera de la copia | Bloquear siempre sin aprobación humana explícita del responsable de la cuenta |
| 19 | Añadir palabra clave positiva | Forma validada en lote | Bloquear si la palabra ya existe en otro grupo o figura como negativa |
| 20 | Pausar palabra clave | Forma validada en laboratorio | Bloquear si es la única palabra activa del grupo de anuncios |
| 21 | Restringir concordancia | Forma validada en laboratorio | Bloquear si la estrategia es automatizada y lleva <14 días tras el último cambio |
| 22 | Consolidar palabras duplicadas | Consolidar duplicadas: requiere revisión entre grupos | Bloquear si las instancias tienen URL final o concordancia distinta |
| 23 | Separar campaña de marca | Guía humana | Bloquear si la campaña nueva no tiene presupuesto asignado aprobado |
| 24 | Reducir puja en móvil | Validación aceptada por Google, sin aplicación | Bloquear si la campaña usa estrategia sin ajustes de dispositivo o el recurso de llamada es principal |
| 25 | Subir puja en escritorio | Validación aceptada por Google, sin aplicación | Bloquear si el ajuste supera +20% o la campaña ya está limitada por presupuesto |
| 26 | Excluir tablet | Validación aceptada por Google, sin aplicación | Bloquear si tablet es el único dispositivo con conversiones en algún grupo |
| 27 | Quitar socios de búsqueda | Forma validada en lote | Bloquear si la campaña es de PMax o no admite cambiar redes |
| 28 | Quitar Red de Display | Forma validada en lote | Bloquear si la campaña es de Display o Demand Gen por diseño |
| 29 | Excluir emplazamiento | Forma validada en laboratorio | Bloquear si el emplazamiento es la web propia del cliente o un socio declarado |
| 30 | Excluir aplicaciones móviles | Forma validada en laboratorio | Bloquear si la campaña es de promoción de app |
| 31 | Excluir marca en PMax | Guía humana | Bloquear si no existe campaña de búsqueda de marca activa que cubra esas búsquedas |
| 32 | Desactivar recomendaciones automáticas | Guía humana | Bloquear si el cliente pidió mantener alguna recomendación automática por escrito |
| 33 | Subir presupuesto limitado | Presupuestos: compromiso económico fuera de la prueba | Bloquear si el cambio supera +20% o el gasto mensual previsto excede el tope del cliente |
| 34 | Reducir presupuesto de campaña cara | Presupuestos: compromiso económico fuera de la prueba | Bloquear si el cambio supera -20% o hay campaña estacional activa marcada por el cliente |
| 35 | Redistribuir presupuesto | Presupuestos: compromiso económico fuera de la prueba | Bloquear si el total cambia o alguna campaña varía más de ±20% |
| 36 | Frenar sobregasto | Presupuestos: compromiso económico fuera de la prueba | Bloquear si la reducción supera -20% o el cliente fijó gasto mínimo mensual |
| 37 | Corregir infraejecución | Presupuestos: compromiso económico fuera de la prueba | Bloquear si no hay demanda o se supera la inversión acordada |
| 38 | Escalar campaña rentable | Presupuestos: compromiso económico fuera de la prueba | Bloquear si hubo otro aumento en los últimos 14 días o se supera el tope mensual |
| 39 | Reducir inversión por agenda llena | Presupuestos: compromiso económico fuera de la prueba | Bloquear si no hay confirmación del cliente de agenda llena con fecha de revisión |
| 40 | Subir CPC máximo de grupo | Forma validada en lote | Bloquear si el cambio supera +20% o la campaña usa puja automatizada |
| 41 | Bajar CPC máximo de grupo | Forma validada en lote | Bloquear si el cambio supera -20% o el grupo está en prueba activa |
| 42 | Subir CPA objetivo | CPA objetivo: depende de puja automatizada y datos reales | Bloquear si el cambio supera +20% o la estrategia está en fase de aprendizaje |
| 43 | Bajar CPA objetivo | CPA objetivo: depende de puja automatizada y datos reales | Bloquear si el cambio supera -20% o hubo otro cambio de objetivo en 14 días |
| 44 | Cambiar estrategia de puja | Guía humana | Bloquear si la acción de conversión principal no está verificada como fiable |
| 45 | Ajustar puja de palabra clave | Forma validada en laboratorio | Bloquear si la palabra varía más de ±20% respecto al CPC del grupo |
| 46 | Corregir anuncio rechazado | Anuncios y recursos: requieren revisión editorial y de políticas | Bloquear si el motivo de rechazo afecta a la URL o a la política del sector |
| 47 | Pausar anuncio perdedor | Pausa validada por Google, sin aplicación ni diagnóstico de rendimiento | Bloquear si al pausar quedan menos de dos anuncios activos en el grupo |
| 48 | Sustituir titular | Anuncios y recursos: requieren revisión editorial y de políticas | Bloquear si el titular nuevo no está aprobado en la ficha de mensajes del cliente |
| 49 | Mejorar descripción | Anuncios y recursos: requieren revisión editorial y de políticas | Bloquear si la oferta o garantía no está confirmada por el cliente |
| 50 | Añadir enlaces de sitio | Anuncios y recursos: requieren revisión editorial y de políticas | Bloquear si alguna URL nueva devuelve error o redirige a otra página |
| 51 | Añadir textos destacados | Anuncios y recursos: requieren revisión editorial y de políticas | Bloquear si algún destacado no está confirmado en la ficha del cliente |
| 52 | Retirar recursos caducados | Anuncios y recursos: requieren revisión editorial y de políticas | Bloquear si la promoción tiene fecha de fin futura en la ficha del cliente |
| 53 | Probar variante de anuncio | Anuncios y recursos: requieren revisión editorial y de políticas | Bloquear si ya hay un experimento activo en la misma campaña |
| 54 | Pausar por web caída | Pausar o reanudar: cambia el estado de servicio real | Bloquear si la caída no se confirma con una segunda comprobación independiente |
| 55 | Reanudar tras recuperar web | Pausar o reanudar: cambia el estado de servicio real | Bloquear si la pausa no la hizo el piloto o hay pausa manual del cliente |
| 56 | Pausar por formulario roto | Pausar o reanudar: cambia el estado de servicio real | Bloquear si no se ha hecho envío de prueba fallido documentado |
| 57 | Cambiar URL final | Variante pausada validada por Google, sin aplicación | Bloquear si la URL nueva no devuelve 200 o no contiene la oferta del anuncio |
| 58 | Probar nueva landing | Guía humana | Bloquear si la landing nueva no tiene la etiqueta de conversión instalada |
| 59 | Corregir conversiones duplicadas | Guía humana | Bloquear si no se identifica qué etiqueta es la original y válida |
| 60 | Reemplazar señal de conversión débil | Medición y CRM: afecta a toda la cuenta | Bloquear si la acción nueva no ha registrado datos en los últimos 7 días |
| 61 | Excluir periodo de datos rotos | Medición y CRM: afecta a toda la cuenta | Bloquear si el periodo excluido supera 14 días o es posterior a hoy |
| 62 | Importar leads cualificados | Medición y CRM: afecta a toda la cuenta | Bloquear si la importación de prueba falla o falta GCLID en los registros |
| 63 | Importar ventas cerradas | Medición y CRM: afecta a toda la cuenta | Bloquear si los valores importados no coinciden con la muestra validada del CRM |
| 64 | Mapear una etapa del embudo | Medición y CRM: afecta a toda la cuenta | Bloquear si el nombre de etapa no existe en la configuración del CRM del cliente |
| 65 | Ajustar objetivos por calidad de lead | Guía humana | Bloquear si los valores no han sido aprobados por el cliente y documentados |
## Ampliación local posterior a 7105fb95

Estado previo a la relectura. Las prácticas 29 y 30 disponen de validaciones separadas en el laboratorio local. El dominio de ejemplo y la categoría 8 son fijos. Solo se permite validateOnly. El resultado de Google sigue pendiente. No se debe interpretar la compatibilidad técnica como prueba de ahorro ni de entrega en Display.

ADS-65, fases 107 a 110. Codex integró las acciones, la confirmación y los controles. Opus aportó las plantillas y las pruebas de contrato. TypeScript y 377 pruebas en Docker pasaron, con revisión independiente favorable. La sesión de Windows bloqueada impidió completar las comprobaciones en Chrome. Sin escrituras nuevas. Para reanudar, verificar primero la copia y el registro de los cuatro recursos antes de preparar ningún lote.
