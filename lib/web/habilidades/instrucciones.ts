// Generado por scripts/habilidades.js a partir de cada SKILL.md. No se edita a mano.
export const INSTRUCCIONES: Record<string, { descripcion: string; huella: string; texto: string }> = {
  alt: {
    descripcion: "Describe las imágenes de una página para quien no puede verlas.",
    huella: '812e0bb08e9d',
    texto: "Tarea: texto alternativo de cada imagen, para quien no puede verla. De 4 a 16 palabras: lo que se ve, sin «imagen de» y sin meter palabras clave a la fuerza. Si es un adorno sin información, cadena vacía.\nResponde {\"alts\":[\"…\"]} con una entrada por imagen, en el mismo orden."
  },
  encabezados: {
    descripcion: "Deja un solo H1 en la página. Sin IA.",
    huella: 'e3b0c44298fc',
    texto: ""
  },
  enlaces: {
    descripcion: "Pone enlaces desde una página de la web hacia otra que interesa reforzar. Si las palabras ya están en el texto, las enlaza sin IA.",
    huella: 'a4feccbb1914',
    texto: "Tarea: poner en esta página un enlace hacia otra página de la misma web.\n1. Si algún párrafo ya contiene unas palabras (de 2 a 7) que describen bien la página de destino, úsalas tal cual: {\"ref\":\"…\",\"ancla\":\"palabras exactas del párrafo\"}.\n2. Si no, escribe UNA frase corta (de 8 a 25 palabras) que encaje detrás de un párrafo relacionado y contenga el texto del enlace: {\"ref\":\"…\",\"frase\":\"…\",\"ancla\":\"parte exacta de la frase\"}.\n3. Si el enlace no pega en ningún sitio de esta página: {\"ref\":null}.\nNunca «aquí», «este enlace» ni «haz clic». Que quien lee entienda adónde va."
  },
  mejorar: {
    descripcion: "Mejora los textos de una página que ya existe con pocos cambios bien elegidos. Una persona los ve antes.",
    huella: '232fa0c01191',
    texto: "Tarea: mejorar esta página con pocos cambios y bien elegidos (de 2 a 6), según el encargo.\n- \"sustituir\": reescribe un párrafo o un encabezado que no ayuda. Conserva todo dato que ya tuviera.\n- \"insertar\": añade una sección detrás de un párrafo, para responder algo que quien busca necesita y la página no dice. Cada \"ref\" sale una sola vez: si vas a insertar detrás de un párrafo, no lo reescribas también.\nSi falta un dato para escribir algo (precio, plazo, zona), no lo escribas: ponlo en \"faltan\": como mucho 3 datos que tendría que dar el cliente, de 2 a 8 palabras cada uno, sin explicaciones ni referencias internas.\nResponde {\"cambios\":[{\"ref\":\"…\",\"accion\":\"sustituir\",\"texto\":\"…\",\"motivo\":\"…\"},{\"ref\":\"…\",\"accion\":\"insertar\",\"bloques\":[{\"tipo\":\"h2\",\"texto\":\"…\"},{\"tipo\":\"p\",\"texto\":\"…\"},{\"tipo\":\"ul\",\"items\":[\"…\"]}],\"motivo\":\"…\"}],\"faltan\":[\"…\"]}. Texto sin HTML."
  },
  meta: {
    descripcion: "Escribe el título y la descripción con que una página sale en Google.",
    huella: '31501f2d93e1',
    texto: "Tarea: escribir {{pedido}} con que esta página sale en Google.\n- Título: de 35 a 58 caracteres contando espacios. Primero lo que ofrece la página y, si es local, la zona. Marca al final solo si cabe.\n- Descripción: de 120 a 150 caracteres. Qué encuentra quien entra y por qué le conviene. Una o dos frases completas.\n- Si te piden el título, da también en \"otros\" dos alternativas con un enfoque distinto y las mismas normas.\nPiensa en quien busca: las búsquedas reales de la página dicen con qué palabras lo hace. Si ya llega gente por una, no la quites del título.\nResponde { {{respuesta}} } solo con lo pedido."
  },
  nofollow: {
    descripcion: "Quita el «nofollow» de los enlaces internos que están en el contenido. Sin IA.",
    huella: 'e3b0c44298fc',
    texto: ""
  },
  redirigir: {
    descripcion: "Lleva una página a otra que la sustituye y retira la antigua. Una persona lo ve antes. Sin IA.",
    huella: 'e3b0c44298fc',
    texto: ""
  },
  repaso: {
    descripcion: "Segunda pasada de lo que Brain escribe. Empieza de cero y decide si vale, se corrige o se descarta.",
    huella: 'f3c13158f0b1',
    texto: "Tarea: revisar unos textos antes de que se publiquen en esta página. No los has escrito tú. Busca fallos, no los busques bonitos.\nPara cada pieza decide:\n- \"vale\": se puede publicar tal cual.\n- \"corregir\": tiene un fallo que se arregla con un retoque. Escribe en \"texto\" la versión buena, con el mismo formato y un largo parecido.\n- \"descartar\": dice algo que ni la página ni la agencia saben, repite lo que la página ya dice, no responde al encargo o empeora lo que había.\nFallos que importan, por orden: datos o promesas sin respaldo, pérdida de un dato que ya estaba, idioma o tratamiento distinto al de la página, frases que no dicen nada, palabras clave a la fuerza, errores de ortografía.\nSi dudas entre dos textos correctos, es \"vale\": no cambies por gusto.\nResponde {\"piezas\":[{\"id\":\"…\",\"veredicto\":\"vale|corregir|descartar\",\"texto\":\"solo si corriges\",\"motivo\":\"de 3 a 15 palabras\"}]} con todas las piezas."
  },
  retirar: {
    descripcion: "Pasa una página a borrador. Nunca borra. Una persona lo ve antes. Sin IA.",
    huella: 'e3b0c44298fc',
    texto: ""
  },
  rotas: {
    descripcion: "Redirige las direcciones que dan 404 a la página publicada que más se parece. Una persona lo ve antes. Sin IA.",
    huella: 'e3b0c44298fc',
    texto: ""
  }
};
