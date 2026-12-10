> Investigación para el bloque C (pruebas de usabilidad con perfiles simulados), 10-11 dic 2026, hecha por un agente Fable 5.2 con búsqueda web. Copia íntegra del informe; base del protocolo de 12 perfiles.

# Pruebas de usabilidad con perfiles simulados por IA: fundamento y protocolo

Investigación web del 10 dic 2026, unas 40 páginas leídas. No he creado ningún archivo en el repo; el informe completo es este mensaje.

**Marcas de verificación**
- **[V]** = dato leído en la página enlazada. La lectura la hace un modelo pequeño que resume la página, así que conviene reabrir la fuente antes de citar una cifra en un documento definitivo.
- **[F]** = solo visto en el fragmento del buscador, sin abrir la fuente.
- **[NV]** = no verificado (de memoria, o la fuente no se pudo abrir). Todos se repiten en la lista final.

**Conclusión en una frase:** los usuarios simulados sirven para generar hipótesis y para inspeccionar pantallas, pero no producen datos de comportamiento fiables. El protocolo debe separar lo que mide un instrumento (contraste, tamaños, foco), lo que se observa en el recorrido (pasos, bloqueos) y lo que «opina» el perfil, que siempre es hipótesis.

---

## 1. Validez de los usuarios simulados con LLM

### 1.1 Qué dicen los estudios

| Estudio | Qué hizo | Resultado clave |
|---|---|---|
| UXAgent (Lu et al., 2025) https://arxiv.org/html/2504.09407v3 | Agentes con persona navegan una web real; generan traza de acciones, razonamiento y entrevista posterior. 16 investigadores de UX revisaron 20 sesiones. | [V] Utilidad 1,38 y confianza 0,63 en escala de -2 a 2; «el LLM puede sustituir a humanos» -0,44. No hay comparación cuantitativa con humanos. Los autores: «no pretende sustituir a participantes humanos», sirve para pilotar el diseño del estudio. El agente no tiene acción de scroll. (La tabla y el texto del artículo dan cifras ligeramente distintas.) |
| Evaluación heurística sintética (Zhong et al., 2025) https://arxiv.org/html/2507.02306v1 | GPT-4, Gemini 1.5 y Claude 3.5 sobre capturas de 2 apps, frente a 5 expertos por app. | [V] GPT-4 cubrió el 73 % y el 77 % de los problemas; los 5 expertos juntos, 57 % y 63 %; un experto solo, ~18 %. Estabilidad entre pasadas y cuentas ~94 %. |
| Mismo estudio, debilidades | | [V] Problemas que cruzan varias pantallas: GPT-4 43-50 % frente a 83-86 % de los expertos. «Consistencia y estándares»: 40-46 % frente a 54-60 %. Falsos positivos: 43 de 49 y 52 de 55 hallazgos de gravedad 0 eran del LLM, sobre todo por reconocer mal un componente o no entender una convención. Duplicados: 8-9 por app (humanos, 0). |
| Feedback de GPT-4 sobre maquetas (Duan et al., CHI 2024) https://arxiv.org/html/2403.13139v1 | Plugin de Figma, 51 interfaces, 3 evaluadores; comparación con 12 expertos en 12 interfaces. | [V] 52 % de sugerencias correctas, 19 % parcialmente, 29 % incorrectas. Precisión 0,60 y exhaustividad 0,38 (humano medio: 0,83 y 0,34). El 62 % de los problemas solo los vieron humanos, sobre todo los globales. Bueno en textos, etiquetas, jerga, alineación y contraste. Malo en aplicar pautas sin contexto (pedir etiqueta a iconos universales) y en repetir el mismo aviso. La utilidad baja al iterar: correctas del 52 % al 39 %. |
| Recorrido cognitivo sintético (Zhong, McDonald, Hsieh, 2025) https://arxiv.org/html/2512.03568v1 | GPT-4 y Gemini 2.5 Pro recorren 12 tareas en 2 apps móviles, frente a 10 humanos. | [V] Éxito de tarea: humanos 88,2 %, GPT-4 100 %, Gemini 97,2 %. Pasos: 10,4 frente a 7,5. Puntos de fallo: 7,5 por humano frente a 0,5-0,6 por pasada del LLM (10 distintos frente a 3 en total). El LLM elige la opción más plausible y no explora ni se confunde. |
| Mismo estudio, segunda parte | Se pide al LLM puntuar la confusión de cada pantalla. | [V] Con el historial del recorrido predice los puntos de fallo humanos (razón de probabilidades ~5-7, kappa entre pasadas ~0,64). Sin contexto, pantalla a pantalla, casi no predice (kappa de -0,09 a 0,62). |
| Agent A/B (2025-26) https://arxiv.org/html/2504.09723v4 | 1.000 agentes en Amazon frente a un test A/B humano. | [V] Humanos ~16 acciones por sesión, agentes ~6; búsquedas 6,4 frente a 1,4. Los agentes «simplifican la exploración»; es complemento, no sustituto. |
| «What Would GPT Click» (Kuric et al., 2026) https://arxiv.org/abs/2605.18302 | 12 pruebas de primer clic, 3.431 humanos. | [V, solo resumen] La distribución de clics del LLM difiere significativamente de la real en el 53 % de las tareas. Personas, razonamiento en cadena y parámetros de muestreo lo hacen más creíble, no más fiel. |
| Inspección con IA generativa (Campos et al., 2025) https://arxiv.org/abs/2510.17056 | GPT-4o y Gemini 2.5 Flash frente a 4 inspectores. | [V, solo resumen] Los humanos tienen más precisión y cobertura; la IA, más falsos positivos y redundancia, pero encuentra defectos nuevos. Lo mejor es combinarlos. |
| NN/g, usuarios sintéticos https://www.nngroup.com/articles/synthetic-users/ | Entrevistas sintéticas frente a reales. | [V] «No puede producir datos de comportamiento». Complacencia: dicen haber terminado todos los cursos, valoran bien lo que los reales rechazan, «les importa todo» sin priorizar. Tratar los resultados como hipótesis y no presentarlos nunca como investigación real. |
| NN/g, sintéticos frente a encuestados https://www.nngroup.com/articles/synthetic-users-vs-human-respondents/ | 120 sintéticos frente a 604 humanos. | [V] Coinciden en la tendencia dominante, pero los sintéticos colapsan a ~12 respuestas frente a más de 50 humanas, y arrastran los subgrupos hacia la mayoritaria (93 % frente a 44 % en jefes de producto). |
| NN/g, estudios de simulación https://www.nngroup.com/articles/ai-simulations-studies/ | Revisión de gemelos digitales. | [V] Los perfiles basados solo en demografía captan tendencias pero no magnitud ni variabilidad; añadir datos reales de la persona mejora la precisión (0,85 frente a ~0,70). |
| Wang et al., 2024-25 https://arxiv.org/abs/2402.01908 | LLM que sustituyen a participantes por grupo de identidad. | [F] Los LLM «tergiversan y aplanan» los grupos; sus respuestas son menos diversas que las humanas y subir la temperatura no lo arregla. |

Otros dos trabajos aparecieron en la búsqueda sin abrirse [F]: WebProber (https://arxiv.org/pdf/2509.05197), un agente que encontró 29 problemas en 120 webs sin comparación con humanos, y UXCascade (https://www.arxiv.org/pdf/2601.15777).

### 1.2 Qué detectan bien y qué no

**Bien** (respaldado por los estudios de arriba):
- Textos, etiquetas confusas, jerga, mensajes de error flojos.
- Jerarquía visual, alineación, espaciado, desorden («diseño minimalista»: 74-86 % frente a 38-42 % de los expertos).
- Inconsistencias dentro de una misma pantalla.
- Cobertura amplia y estable entre pasadas en inspección.
- No se cansan: el rendimiento humano cae a lo largo de las tareas y el del LLM no.

**Mal:**
- **Confusión y exploración humanas.** El agente va por el camino óptimo, completa el 100 % y hace menos pasos. El éxito y el número de pasos simulados son un límite optimista, no una estimación.
- **Problemas entre pantallas** y de arquitectura global.
- **Distribuciones reales** (dónde hace clic la gente, cuánto varía).
- **Falsos positivos** por no reconocer un componente o una convención; en una herramienta de dominio como Ads el riesgo es mayor (los estudios no probaron apps de dominio).
- **Percepción y motricidad.** Un LLM no «ve peor» ni «apunta peor» por decirle que tiene 70 años. Esto es una inferencia mía a partir de los estudios, no un resultado medido: contraste, tamaño y foco hay que medirlos con instrumento.
- **Opinión y satisfacción**, por la complacencia.

### 1.3 Sesgos conocidos
- Complacencia y positividad.
- Hiperracionalidad y exceso de detalle («no parecen humanos reales, son muy detallados», UXAgent).
- Colapso a la respuesta típica; se pierde la cola larga.
- Estereotipo y aplanamiento del perfil.
- Duplicados.
- Reabrir un hallazgo descartado apoyándose en otra pauta.
- Memoria perfecta del historial: los humanos olvidan dónde estaba una función.
- Dependencia de la versión del modelo.

### 1.4 Cómo diseñar el método para que sea fiable
Cada punto deriva de los estudios anteriores:

1. **Agente que navega de verdad**, con captura además del DOM. El DOM solo no muestra solapes ni centrado (Duan) y el agente de UXAgent ni siquiera tenía scroll.
2. **Pensar en voz alta paso a paso con puntuación de confusión por pantalla** (nada, algo, mucho) y con el historial. Es lo único que alineó al LLM con los fallos humanos. Pedir también «qué otras opciones parecían válidas»: dos opciones plausibles es señal de ambigüedad aunque el agente acierte.
3. **No dar el camino ni el nombre de los menús en la tarea.** Enunciado en lenguaje del usuario, con criterio de éxito observable.
4. **Limitar el conocimiento del perfil con reglas operativas**, no con adjetivos: «no conoces el término X», «no pasas el ratón por encima de iconos», «abandonas a los N intentos fallidos», «lees solo títulos y la primera línea».
5. **Tres pasadas o más por perfil y tarea.** Un hallazgo cuenta si se repite en dos de tres. NN/g recomienda la media de tres evaluadores para la gravedad; el kappa entre pasadas fue ~0,64.
6. **Deduplicar** antes de contar.
7. **Separar tres capas de evidencia:**
   - **Medida por instrumento:** contraste, tamaño de objetivo, foco, etiquetas, reflow a 320 px, zoom al 200 %. Con axe, Lighthouse o medición del DOM, no con opinión.
   - **Observada en la traza:** pasos, retrocesos, callejones, errores, pantallas confusas.
   - **Declarada por el perfil:** opinión, SUS, «me gusta». Siempre hipótesis.
8. **Juez distinto del que construyó**, con instrucción de buscar falsos positivos («¿es una convención?», «¿el componente existe y es lo que dice el hallazgo?»).
9. **Comparar entre perfiles.** Lo que solo aparece en un perfil extremo es hipótesis de ese perfil; lo que aparece en varios es candidato fuerte.
10. **Anclar con realidad.** Una sola sesión con una persona real del equipo calibra más que cien pasadas (los datos reales del individuo mejoran la fidelidad, según la revisión de NN/g). Etiquetar todo informe como «simulado».
11. **Fijar modelo y versión** y guardar los prompts.
12. **No reutilizar el mismo evaluador en muchas iteraciones** sobre la misma pantalla sin enseñarle lo ya descartado: la utilidad cae.

---

## 2. Perfiles: qué dice la investigación

Aviso de alcance: un niño de 11 años o una persona de 75 no son usuarios reales de un panel interno de agencia. Sirven como perfiles extremos: lo que les bloquea suele molestar, en menor grado, a un novato o a alguien con prisa. Sus hallazgos solo se aplican si los respalda un criterio medible (sección 5).

### 2.1 Niños de 10-13 años
Fuente: NN/g, 3 estudios, 125 niños de 3-12 años. https://www.nngroup.com/articles/childrens-websites-usability-issues/ [V]
- Los de 9-12 escanean, usan el botón Atrás y hacen algo de scroll, como los adultos.
- Fuente de 12 puntos para los mayores (14 para los pequeños).
- Se saltan los párrafos largos de instrucciones.
- La navegación redundante les resulta «muy confusa» (a los adultos, «ligeramente»).
- Teclean despacio y controlan peor el ratón.
- Quieren gratificación instantánea; prueban muchas opciones y «barren» la pantalla.
- Reaccionan mal a contenido un curso por encima o por debajo del suyo.
- El artículo no da tamaños de objetivo ni umbrales de espera.

Para los 13 años, adolescentes (100 usuarios de 13-17). https://www.nngroup.com/articles/usability-of-websites-for-teenagers/ [V]
- Rinden peor que los adultos por lectura insuficiente, estrategias de búsqueda pobres y mucha menos paciencia.
- Exceso de confianza, abandonan pronto, culpan al sitio.
- Odian la letra pequeña y el texto denso.
- El artículo no da el porcentaje de éxito; la cifra «55 % frente a 66 %» que recuerdo es [NV].

En un panel de agencia: jerga (CPC, ROAS, «encargo»), iconos sin texto, instrucciones largas y cualquier espera sin indicador.

### 2.2 Adultos mayores y usuarios de software antiguo
NN/g 2013, 31 mayores de 65 frente a 20 de 21-55. https://www.nngroup.com/articles/usability-seniors-improvements/ [V]

| Métrica | Mayores de 65 | 21-55 |
|---|---|---|
| Éxito | 55,3 % | 74,5 % |
| Tiempo por tarea | 7:49 | 5:28 |
| Errores | 2,4 | 1,1 |
| Satisfacción (1-7) | 4,1 | 4,6 |

- El 45 % se mostraba incómodo probando cosas nuevas.
- Abandonan casi el doble, y unos 30 segundos antes.
- Se culpan a sí mismos el 90 % de las veces (los jóvenes, el 58 %).
- El 95 % son metódicos (jóvenes, 35 %).
- El 45 % tiene problemas con pestañas y ventanas.
- La mitad guarda listas de pasos escritas, así que un rediseño las invalida.
- Mínimo 12 puntos de fuente por defecto.

Actualización de NN/g (123 participantes en tres rondas). https://www.nngroup.com/articles/usability-for-senior-citizens/ [V]
- La capacidad de usar webs baja un 0,8 % por año entre los 25 y los 60.
- Letra pequeña y clara, botones, desplegables y enlaces pequeños son difíciles.
- Los formularios que solo aceptan un formato (teléfono con guiones) y los errores poco visibles o mal redactados les penalizan.

W3C WAI: con la edad bajan la sensibilidad al contraste, la motricidad fina y la memoria a corto plazo. https://www.w3.org/WAI/older-users/ [V, sin cifras]

Modelos mentales. https://www.nngroup.com/articles/mental-models/ [V]
- Los usuarios esperan que tu sistema funcione como los que ya usan.
- Inercia: un solo malentendido contamina toda la sesión.
- Ante un desajuste, o se cambia el sistema o se corrige el modelo con etiquetas e instrucciones.

No encontré un estudio primario específico sobre «usuarios de software de escritorio antiguo» (esperar Guardar explícito, barra de menús, doble clic). Ese perfil es una extrapolación del artículo de modelos mentales: [NV].

### 2.3 Jóvenes nativos digitales
NN/g, 18-25 años: 91 participantes, 372 sitios, 7 países. https://www.nngroup.com/articles/young-adults-ux/ [V]
- Extremadamente confiados; «hacen clic primero y preguntan después», lo que los hace propensos a errores.
- Usan muchas pestañas y aparcan páginas.
- Culpan al sitio, no a sí mismos.
- Toman Google como referencia de sencillez.
- No leen bloques de texto.
- Rechazan el tono condescendiente o que intenta ser moderno.
- Los adolescentes no son «expertos en tecnología» por defecto, y la soltura en móvil no se transfiere a otros dispositivos (artículo de adolescentes).
- No encontré un estudio de NN/g específico sobre la generación Z; el artículo cubre 18-25 años y la generación del milenio. Lo específico de esa generación es [NV].

En el panel: acciones destructivas sin deshacer, confirmaciones que se aceptan sin leer, formularios enviados a medias.

### 2.4 Baja visión
W3C. https://www.w3.org/TR/low-vision-needs/ [V]
- Categorías: agudeza, sensibilidad a la luz, sensibilidad al contraste, campo visual y visión del color.
- La OMS estima 246 millones de personas con baja visión.
- Necesidades: texto ampliable sin ampliar toda la interfaz, reflow en una sola dirección, espaciado ajustable, mantener el punto de atención al ampliar, y etiquetas y avisos cerca del foco visual.
- Con zoom al 400 %, un aviso en la esquina opuesta no se ve.

Criterios WCAG ligados: 1.4.3, 1.4.4, 1.4.10, 1.4.11, 1.4.12, 1.4.13, 2.4.7, 2.4.11.

En el panel: tablas anchas de Ads con scroll en dos direcciones, avisos emergentes lejos de la acción, gris claro sobre blanco.

### 2.5 Daltonismo
- Prevalencia: aproximadamente 1 de cada 12 hombres (8 %) y 1 de cada 200 mujeres. https://www.w3.org/TR/low-vision-needs/ [V]
- WCAG 1.4.1 (A): el color no puede ser el único medio de transmitir información.
- NN/g: en paneles, usar forma, agrupación y proximidad como señal principal y el color como refuerzo; el color no transmite orden ni magnitud. https://www.nngroup.com/articles/dashboards-preattentive/ [V]

En el panel: estados solo en rojo o verde (subida o bajada de métricas, aprobado o rechazado, semáforos), series de gráficos distinguidas solo por color, errores marcados solo con borde rojo.

### 2.6 Dislexia
Rello y Baeza-Yates, 2012: 23 personas con dislexia y 92 de control, con seguimiento ocular. https://www.w3.org/WAI/RD/2012/text-customization/r11 [V]
- Negro sobre crema fue el par más rápido y negro sobre amarillo el más lento.
- Solo el 13,6 % de los disléxicos prefirió negro sobre blanco, frente al 32,7 % del control.
- La preferencia no correlaciona con el rendimiento.
- Aun así, los pares deben cumplir el contraste WCAG.

Rello y Baeza-Yates, 2013 [F, visto en un espejo, no en el original]: 28 participantes; el tamaño de fuente mejora legibilidad y comprensión, el interlineado no tuvo efecto significativo; recomiendan 18 puntos.

Guía de estilo de la British Dyslexia Association [NV, la página dio 404]: sans serif, 12-14 puntos, interlineado 1,5, sin cursiva ni mayúsculas sostenidas, sin justificar. Dyslexia Scotland (https://dyslexiascotland.org.uk/dyslexia-friendly-typed-formats) [F] da mínimo 12 puntos e interlineado 1,5.

WCAG 1.4.12 (AA): el contenido debe soportar interlineado 1,5, espaciado de letras 0,12 y de palabras 0,16.

En el panel: códigos y abreviaturas parecidas, cifras largas sin separador, texto justificado, bloques densos, términos casi iguales («Encargos» y «Entregas»), campos que piden teclear exacto sin autocompletar.

### 2.7 Móvil con prisa
- Objetivo táctil mínimo de 1 cm × 1 cm físicos (estudio de Parhi et al.). Yema del dedo 1,6-2 cm, pulgar ~2,5 cm. Un objetivo de 6 mm necesitó unos 10 intentos en una sesión. https://www.nngroup.com/articles/touch-target-size/ [V]
- WCAG 2.5.8 (AA): 24 × 24 px CSS, con excepción por espaciado. WCAG 2.5.5 (AAA): 44 × 44. https://www.w3.org/TR/WCAG22/ [V]
- Lectura en móvil: la comprensión es equivalente a la de escritorio (~3 puntos mejor, sin relevancia práctica), pero el texto difícil se lee más lento, ~30 ms más por palabra. https://www.nngroup.com/articles/mobile-content-is-twice-as-difficult/ [V]
- Baymard: sin marcar campos obligatorios y opcionales, el 75 % de los usuarios móviles tuvo problemas graves de formulario. https://baymard.com/blog/required-optional-form-fields [V]
- Tiempos de respuesta: 0,1 s instantáneo; 1 s sin perder el hilo; a los 10 s se pierde la atención y hace falta progreso y poder cancelar. https://www.nngroup.com/articles/response-times-3-important-limits/ [V]
- Sesiones móviles cortas e interrumpidas: no encontré la cifra de NN/g [NV].

En el panel: aprobar desde el móvil, tablas que no hacen reflow (1.4.10 a 320 px), acciones que dependen de pasar el ratón por encima, perder el formulario tras una interrupción.

### 2.8 Novatos frente a expertos
- NN/g: facilidad de aprendizaje para novatos y atajos para expertos, ocultos o atenuados para los primeros. En herramientas de uso diario la velocidad del experto pesa mucho. https://www.nngroup.com/articles/novice-vs-expert-users/ [V]
- Heurística 7, «flexibilidad y eficiencia de uso». https://www.nngroup.com/articles/ten-usability-heuristics/ [V]
- Iconos: solo unos pocos (inicio, imprimir, buscar) son casi universales; «debe haber una etiqueta de texto junto al icono», visible siempre y no al pasar el ratón. En una prueba, ningún participante pulsó un icono de reloj sin etiqueta. https://www.nngroup.com/articles/icon-usability/ [V]
- Jerga: los expertos también prefieren lenguaje llano y escaneable. La jerga vale solo si el público la comparte; los términos internos de marca son una barrera. Frases de 15-20 palabras como máximo. https://www.nngroup.com/articles/plain-language-experts/ [V]

### 2.9 Usuarios de herramientas profesionales densas
NN/g, 8 pautas para aplicaciones complejas. https://www.nngroup.com/articles/complex-application-design/ [V]
1. Aprender haciendo, sin riesgo.
2. Ayudar a adoptar métodos más eficientes.
3. Caminos flexibles.
4. Ayudar a seguir acciones y razonamientos, y a retomar tras una interrupción.
5. Coordinar con otras herramientas (exportar).
6. Reducir el desorden sin reducir la capacidad.
7. Pasar de la información principal a la secundaria sin salir de la pantalla.
8. Hacer saliente lo importante, a menudo quitando en vez de añadiendo.

El resto (tablas, divulgación progresiva, estados vacíos) está en la sección 4.

---

## 3. Marcos para clasificar y priorizar

### 3.1 Las 10 heurísticas de Nielsen
https://www.nngroup.com/articles/ten-usability-heuristics/ [V]

H1 visibilidad del estado · H2 correspondencia con el mundo real · H3 control y libertad · H4 consistencia y estándares · H5 prevención de errores · H6 reconocer mejor que recordar · H7 flexibilidad y eficiencia · H8 diseño estético y minimalista · H9 ayudar a reconocer, diagnosticar y recuperarse de errores · H10 ayuda y documentación.

### 3.2 Escala de gravedad de Nielsen
https://www.nngroup.com/articles/how-to-rate-the-severity-of-usability-problems/ [V]

- 0 = no es un problema.
- 1 = cosmético.
- 2 = menor, prioridad baja.
- 3 = mayor, prioridad alta.
- 4 = catástrofe, imprescindible arreglar.

Factores: frecuencia, impacto y persistencia. La gravedad de un solo evaluador «no es fiable»; la media de tres es suficiente en la práctica. De ahí las tres pasadas más el juez.

### 3.3 ISO 9241-11:2018 e ISO 9241-110:2020
- **9241-11.** Usabilidad = grado en que usuarios especificados alcanzan objetivos especificados con eficacia, eficiencia y satisfacción en un contexto de uso especificado. [F, definición por fuentes secundarias; iso.org confirma vigencia, revisada en 2023] https://www.iso.org/standard/63500.html
  - Consecuencia práctica: cada tarea declara usuario, objetivo y contexto, y mide las tres cosas.
- **9241-110.** Vigente, confirmada en 2025 [F]. https://www.iso.org/standard/75258.html
  - Los siete principios son [NV, no pude abrir el texto]: adecuación a la tarea, autodescripción, conformidad con las expectativas, facilidad de aprendizaje, controlabilidad, robustez frente a errores de uso e implicación del usuario.

### 3.4 WCAG 2.2: criterios relevantes
https://www.w3.org/TR/WCAG22/ [V, niveles y cifras leídos]

| Criterio | Nivel | Requisito |
|---|---|---|
| 1.1.1 Contenido no textual | A | Alternativa de texto (iconos sin texto) |
| 1.3.1 Información y relaciones | A | Estructura determinable por programa (tablas, encabezados) |
| 1.3.5 Propósito del campo | AA | Autocompletado |
| 1.4.1 Uso del color | A | El color no es el único medio |
| 1.4.3 Contraste mínimo | AA | 4,5:1; texto grande (18 pt, o 14 pt negrita) 3:1 |
| 1.4.4 Cambio de tamaño del texto | AA | 200 % sin pérdida |
| 1.4.10 Reflow | AA | Sin scroll en dos dimensiones a 320 px CSS de ancho |
| 1.4.11 Contraste no textual | AA | 3:1 en componentes y gráficos |
| 1.4.12 Espaciado del texto | AA | Interlineado 1,5; párrafo 2; letras 0,12; palabras 0,16 |
| 1.4.13 Contenido al pasar el ratón o al foco | AA | Descartable, alcanzable con el puntero y persistente |
| 2.1.1 / 2.1.2 Teclado | A | Todo operable por teclado, sin trampas |
| 2.2.1 Tiempo ajustable | A | Aviso de al menos 20 s para prorrogar (caducidad de sesión) |
| 2.4.3 Orden del foco | A | Preserva el significado |
| 2.4.4 Propósito de los enlaces | A | Claro por el texto o su contexto |
| 2.4.6 Encabezados y etiquetas | AA | Descriptivos |
| 2.4.7 Foco visible | AA | Indicador visible |
| 2.4.11 Foco no oculto | AA | No tapado del todo (cabeceras fijas) |
| 2.4.13 Apariencia del foco | AAA | Perímetro de 2 px y 3:1 |
| 2.5.3 Etiqueta en el nombre | A | El nombre accesible contiene la etiqueta visible |
| 2.5.7 Arrastre | AA | Alternativa sin arrastrar |
| 2.5.8 Tamaño del objetivo | AA | 24 × 24 px CSS |
| 2.5.5 Tamaño del objetivo mejorado | AAA | 44 × 44 px CSS |
| 3.1.1 Idioma de la página | A | Declarado |
| 3.2.3 / 3.2.4 Navegación e identificación consistentes | AA | Mismo orden; misma función, mismo nombre |
| 3.2.6 Ayuda consistente | A | Mismo lugar |
| 3.3.1 Identificación de errores | A | Identificar el campo y describir el error en texto |
| 3.3.2 Etiquetas o instrucciones | A | Siempre que se pide un dato |
| 3.3.3 Sugerencia ante errores | AA | Proponer la corrección |
| 3.3.4 Prevención de errores | AA | Reversible, comprobado o confirmado en envíos legales, financieros o que modifican datos (aprobaciones, cambios en Ads) |
| 3.3.7 Entrada redundante | A | No volver a pedir lo ya introducido |
| 3.3.8 Autenticación accesible | AA | Sin prueba cognitiva obligatoria |
| 4.1.2 Nombre, función, valor | A | Determinables por programa |
| 4.1.3 Mensajes de estado | AA | Anunciables sin recibir el foco («Guardado») |

Excepciones de 2.5.8: espaciado (un círculo de 24 px centrado en el objetivo no toca otro objetivo), control equivalente en la página, enlace dentro de una frase, tamaño fijado por el navegador, presentación esencial.

### 3.5 SUS
https://www.bentley.edu/centers/user-experience-center/what-every-client-should-know-about-sus-scores [V]

- 10 ítems en escala de 1 a 5.
- Puntuación: en los impares, valor menos 1; en los pares, 5 menos el valor; se suma y se multiplica por 2,5 para obtener 0-100.
- La media de sitios web es 68 (Bangor, Kortum y Miller, 2008); excelente, cerca de 80. Un 68 no es un aprobado.
- No es diagnóstico: no dice qué falla.
- Recomiendan 8-20 participantes.
- Los adjetivos de Bangor (OK ≈ 51, Bueno ≈ 71, Excelente ≈ 85) son [F].

**Simularlo con cuidado:**
- No encontré ningún estudio que valide un SUS simulado frente a uno humano.
- Los sintéticos tienen menos varianza y tienden a agradar (NN/g, sección 1.1).
- Úsalo solo como indicador relativo: misma versión del modelo, mismos perfiles, antes y después de un cambio, o entre pantallas.
- Nunca lo compares con el 68 ni lo presentes como SUS real.
- Pásalo después del recorrido, con la traza delante, y pide justificar cada ítem con un momento concreto de la sesión.
- Reporta mediana y rango de las pasadas.

### 3.6 Métricas de tarea
ISO 9241-11: eficacia, eficiencia, satisfacción.

- **Éxito:** completo, parcial o fallo, con criterio observable.
- **Pasos y clics** frente al camino óptimo (desviación).
- **Errores** y retrocesos.
- **Pantallas con confusión** de «algo» o «mucho».
- **Abandono** según la regla del perfil.
- **Tiempo:** el del agente no es tiempo humano. Usa pasos y, si acaso, un modelo tipo KLM como estimación [NV: no he verificado ninguna fuente sobre KLM].

Como referencia humana, la tabla de NN/g de la sección 2.2 (éxito, tiempo, errores) muestra el orden de magnitud de las diferencias entre grupos. El agente da cotas optimistas: 100 % de éxito frente al 88 % humano.

Regla de los 5 usuarios: problemas encontrados = N(1 − (1 − L)^n), con L = 31 %; 5 usuarios encuentran ~85 %. Con tres o más grupos, 3 usuarios por grupo. https://www.nngroup.com/articles/why-you-only-need-to-test-with-5-users/ [V]

No hay base para aplicar esa L a agentes: cada pasada sintética encontró 0,5-0,6 puntos de fallo frente a 7,5 por humano.

---

## 4. Pautas para paneles densos y herramientas B2B

**Carga cognitiva y saliencia**
- Reducir el desorden sin quitar capacidad; hacer saliente lo importante quitando ruido. (Pautas 6 y 8 de aplicaciones complejas, sección 2.9.)

**Paneles de datos.** https://www.nngroup.com/articles/dashboards-preattentive/ [V]
- Vista de un vistazo.
- Longitud y posición (barras, líneas) para cantidades.
- Evitar tartas y anillos salvo que una parte domine; evitar 3D y medidores radiales.
- El color no codifica magnitud.

**Divulgación progresiva.** https://www.nngroup.com/articles/progressive-disclosure/ [V]
- Mejora aprendizaje, eficiencia y tasa de error.
- Dos condiciones: reparto correcto (lo frecuente, arriba) y progresión obvia (control visible y etiqueta que anticipe lo que hay detrás).
- Más de dos niveles suele dar mala usabilidad.

**Tablas.** https://www.nngroup.com/articles/data-tables/ [V]
- Cuatro tareas: encontrar registros, comparar, ver o editar una fila, actuar sobre registros.
- Primera columna con un nombre legible, no un identificador.
- Cabecera y primera columna fijas.
- Cebra, bordes o resaltado al pasar el ratón.
- Filtros visibles, con indicación de cuáles están activos.
- Ocultar y reordenar columnas sin depender solo del arrastre (enlaza con WCAG 2.5.7).
- Edición en panel no modal mejor que en modal.
- Una o dos acciones por fila en línea; más, quedan escondidas.
- Acciones en lote con casillas y «seleccionar todo».
- Alineación de números a la derecha: el artículo no la cubre [NV].

**Estados vacíos.** https://www.nngroup.com/articles/empty-state-interface-design/ [V]
- Comunican el estado: cargando, error o simplemente sin datos.
- Enseñan la función.
- Dan un camino directo, con un botón para empezar.

**Formularios** (Baymard). https://baymard.com/blog/required-optional-form-fields y https://baymard.com/blog/inline-form-validation [V]
- Marcar obligatorios y opcionales: marcando solo los opcionales, el 32 % tuvo errores de validación.
- Validar al salir del campo, no antes.
- Quitar el error en cuanto se corrige.
- Usar validación positiva.
- No usar el texto de ejemplo del campo como etiqueta [F, guía de Google, no de Baymard].

**Errores.** https://www.nngroup.com/articles/error-message-guidelines/ [V]
- Visibles y junto al origen, con señal redundante.
- Lenguaje llano, problema concreto y remedio, sin culpar.
- Conservar lo ya escrito.

**Esperas:** límites de 0,1 s, 1 s y 10 s (sección 2.7).

**Aprobaciones y acciones con efecto externo:** WCAG 3.3.4 (reversible, comprobado o confirmado) más H3 y H5.

---

## 5. Propuesta de protocolo

### 5.1 Los 12 perfiles

Cada perfil lleva reglas operativas que el agente debe cumplir. Entre paréntesis, la fuente de la sección 2.

| # | Perfil | Sabe | No sabe | Reglas de comportamiento |
|---|---|---|---|---|
| P1 | Niña de 11 años (2.1) | Móvil, tableta, juegos | Jerga de marketing, siglas, qué es un «encargo» | Lee títulos y botones, salta párrafos de más de 2 líneas; prueba opciones al azar; abandona tras 2 callejones; una espera de más de ~3 s sin indicador = «está roto» (umbral mío, no de fuente) |
| P2 | Adolescente de 14 (2.1) | Redes, buscar | Vocabulario profesional | Exceso de confianza; no lee instrucciones; culpa a la herramienta; abandona pronto |
| P3 | Mayor de 70, uso básico (2.2) | Correo, navegar despacio | Pestañas, iconos modernos, gestos | Metódica, lee todo; no explora; no pulsa lo que no entiende; se culpa; abandona tras 2 errores; marca como ilegible todo texto por debajo de 12 puntos (medido) |
| P4 | Veterano de 58, software de escritorio (2.2, extrapolado) | Excel, un ERP antiguo, mucho dominio de negocio | Autoguardado, menús hamburguesa, avisos emergentes | Busca «Guardar» y «Aceptar»; desconfía si no hay confirmación; espera barra de menús y doble clic; apunta pasos y un cambio de sitio le rompe |
| P5 | Joven de 22, nativo digital (2.3) | Patrones web actuales | El negocio | Clic primero; no lee diálogos y confirma sin leer; varias pestañas; rechaza texto largo; compara con Google |
| P6 | Baja visión (2.4) | La herramienta, nivel medio | — | Zoom del navegador al 200 % y al 400 %, con viewport de 320 px CSS; solo ve una zona de la pantalla; no ve avisos lejos del foco; contraste medido con herramienta |
| P7 | Daltonismo rojo-verde (2.5) | Nivel medio | — | Toda información que dependa solo de rojo, verde o ámbar se trata como no visible; se revisa con filtro de simulación de deuteranopía sobre la captura |
| P8 | Dislexia (2.6) | Nivel medio | — | Confunde términos y códigos parecidos; evita bloques densos; prefiere escoger a teclear; errores al transcribir cifras largas; no usa la búsqueda de texto exacto |
| P9 | Móvil con prisa (2.7) | La herramienta | — | Viewport de 375 px, táctil, sin pasar el ratón; una mano; 60-90 s por tarea (límite mío, no de fuente); una interrupción a mitad (recargar o volver); todo objetivo menor de 24 px = fallo medido |
| P10 | Novata, primer día en la agencia (2.8) | Ofimática, marketing básico | Estructura del panel, nombres internos | No conoce el menú; lee etiquetas; no entiende iconos sin texto; busca ayuda; no adivina términos propios |
| P11 | Experto intensivo (2.8, 2.9) | Todo el panel y Google Ads | — | Quiere teclado, atajos, lote, filtros guardados; cuenta clics; le molestan confirmaciones y pasos innecesarios; detecta datos inconsistentes |
| P12 | Responsable que aprueba, uso ocasional (2.9, 3.3.4) | El negocio y los clientes | Dónde está cada cosa (entra una vez por semana) | Entra desde un aviso; quiere saber qué aprueba, qué pasará y si se puede deshacer; no aprueba si no lo entiende; le interrumpen |

Dos comprobaciones transversales, no perfiles, se pasan siempre:
- Solo teclado: 2.1.1, 2.4.3, 2.4.7, 2.4.11.
- Auditoría automática (axe o Lighthouse) por pantalla.

### 5.2 Plantilla de tarea

```
ID: T-07
Pantalla o flujo: Aprobaciones
Enunciado (en palabras del usuario, sin nombrar menús ni botones):
  «Te han dicho que hay un cambio pendiente de tu visto bueno para el cliente X.
   Encuéntralo, entérate de qué cambia y decide.»
Punto de partida: URL y estado de datos (cuenta de pruebas)
Criterio de éxito observable: estado final en pantalla o en la base (p. ej. propuesta = aprobada)
Éxito parcial: llega a la pantalla pero no completa
Camino óptimo: N pasos (lo define quien conoce el sistema; no se le da al agente)
Límites: pasos máximos = 3 × óptimo; regla de abandono del perfil
Perfiles: P3, P9, P10, P12 · Pasadas: 3 por perfil
Por cada paso el agente registra:
  qué ve · qué espera que pase · opciones que le parecen válidas (todas) ·
  acción · resultado · confusión (0 nada, 1 algo, 2 mucho) · cita literal del texto que le confundió
Al final: éxito S/P/N · pasos · errores · retrocesos · pantallas con confusión ≥ 1 ·
  SUS (opcional, cada ítem justificado con un momento de la traza)
Efectos externos: ninguno real (cuenta de pruebas; nunca clientes ni cuentas reales de Ads)
```

### 5.3 Plantilla de hallazgo

```
ID: H-023
Pantalla y elemento: ruta + selector o captura
Qué pasa (hecho, sin interpretar):
Evidencia:
  tipo: MEDIDA (instrumento y valor: «contraste 3,1:1», «objetivo 18 × 18 px»)
      | OBSERVADA (perfil, tarea, pasada, paso de la traza, captura)
      | DECLARADA (opinión del perfil)
  reproducción: k de n pasadas · perfiles afectados
Respaldo: heurística (H1-H10) · criterio WCAG (número y nivel) · principio ISO · pauta con URL
Gravedad (0-4 de Nielsen): frecuencia / impacto / persistencia → valor
  (mediana de 3 valoraciones; la del juez independiente manda en caso de empate)
Confianza: ALTA (medida, o reproducida en 2 de 3 o más con fuente) | MEDIA | BAJA
Posible falso positivo: ¿es una convención? ¿el componente es lo que dice el hallazgo? (lo rellena el juez)
Propuesta de arreglo y coste estimado (S/M/L)
Decisión: APLICAR | APLICAR SI ES BARATO | HIPÓTESIS | DESCARTADO (motivo)
```

### 5.4 Regla de decisión

**APLICAR** (sin validación humana) si se cumple una de estas:
- **a)** Evidencia medida que incumple un criterio WCAG 2.2 de nivel A o AA con su número (contraste, 2.5.8, foco, etiquetas, reflow, color como único medio).
- **b)** Evidencia observada, reproducida en al menos 2 de 3 pasadas de un perfil o en 2 o más perfiles, que el juez independiente no marca como falso positivo y que respalda una pauta con fuente verificada [V] de este informe (icono sin etiqueta, estado vacío sin acción, campos sin marcar, error sin remedio, acción irreversible sin confirmación).
- **c)** Bloqueo total de tarea (gravedad 4) reproducido, en un perfil que representa a usuarios reales del panel (P4, P9-P12).

**APLICAR SI ES BARATO** (coste S y sin riesgo de regresión): gravedad 2-3 con respaldo de heurística, reproducida, pero solo en perfiles extremos (P1-P3, P5-P8), o AAA (44 px, apariencia del foco).

**HIPÓTESIS** (se anota y no se toca hasta verlo con una persona real o con datos de uso):
- Todo lo que sea evidencia declarada: opiniones, preferencias estéticas, SUS, «es confuso» sin paso en la traza.
- Lo que aparece en una sola pasada.
- Lo que depende de reconocer un componente o una convención de dominio de Ads.
- Problemas de arquitectura global o entre pantallas: el LLM es débil aquí, tanto para verlos como para acertar.
- Cualquier cifra de comportamiento (tiempos, porcentaje de éxito).
- Lo respaldado solo por una fuente marcada [NV] o [F].

**DESCARTADO:** gravedad 0 según el juez, duplicados, o lo que contradice una convención documentada del proyecto.

**Límites del ciclo**
- La ausencia de hallazgos no prueba que una pantalla esté bien: el agente completa el 100 % donde los humanos fallan el 12 %.
- Como mucho dos vueltas de arreglo y nueva auditoría por pantalla, porque la utilidad cae al iterar. Después, sesión con una persona real.

---

## 6. No verificado

1. **ISO 9241-110:2020, nombres de los siete principios:** de memoria; iso.org y el adelanto de ANSI dieron 403. Solo confirmada la vigencia [F].
2. **ISO 9241-11:2018, definición literal:** por fuentes secundarias, no por el texto de la norma.
3. **Guía de la British Dyslexia Association** (12-14 puntos, interlineado 1,5, 60-70 caracteres): la página dio 404. Una fuente secundaria habla de 12-26 puntos; la cifra de 60-70 caracteres no apareció en ninguna.
4. **Rello y Baeza-Yates, 2013** (18 puntos; el interlineado sin efecto): solo fragmento de un espejo. El artículo de 2017 en Springer no se pudo abrir (pide sesión).
5. **Adjetivos y notas del SUS** (Bangor 2009; curva de Sauro y Lewis): solo fragmentos; el PDF dio 404 y MeasuringU 403. La revisión de MeasuringU sobre usuarios sintéticos tampoco se pudo leer.
6. **«What Would GPT Click» (2605.18302) e inspección con IA (2510.17056):** solo los resúmenes; faltan método detallado y cifras de precisión y solapamiento.
7. **Wang et al.:** solo fragmento; no confirmada la publicación en Nature Machine Intelligence.
8. **UXCascade y WebProber:** solo fragmentos.
9. **Adolescentes, «55 % frente a 66 % de éxito»:** de memoria; el artículo actual no lo da.
10. **Generación Z:** no hay estudio específico de NN/g localizado; lo usado es de 18-25 años y adolescentes.
11. **Perfil «software de escritorio antiguo»:** extrapolación sin estudio primario.
12. **Sesiones móviles cortas e interrumpidas:** sin fuente primaria localizada.
13. **KLM como estimador de tiempo, alineación numérica en tablas y texto de ejemplo como etiqueta en Baymard:** no verificados.
14. **Umbrales operativos de los perfiles** (abandono tras 2 errores, 3 s, 60-90 s, 3 × óptimo): son decisiones de diseño mías, no datos de fuentes.
15. **Validez del SUS simulado y de la regla de los 5 usuarios con agentes:** no encontré ningún estudio; las advertencias son inferencia.
16. **Ningún estudio leído probó agentes sobre herramientas internas B2B densas ni en español.** Las cifras de cobertura (73-77 %) vienen de apps móviles de consumo en inglés, y casi todo son preprints de pocos grupos, sin réplicas independientes.
17. **Discrepancias internas detectadas en las fuentes:** UXAgent (tabla frente a texto), Zhong (77 % frente a 78 %), Agent A/B (1 millón frente a 2 millones de humanos; llama «comparables» a tasas distintas), NN/g móvil (276 frente a 286 participantes).
18. **Todas las cifras [V]** se extrajeron con un modelo que resume la página; reabrir la URL antes de citarlas en un documento definitivo.
