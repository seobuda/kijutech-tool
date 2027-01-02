/** «0 comentarios», «1 Comentario», «Un comentario en…»: el rótulo que muchos temas ponen como H1 encima de los comentarios. PURO. */
export const esRotuloComentarios = (t: string): boolean => /^((\d+|una?|sin|no|one|cap) (comentarios?|comentaris?|comments?|respuestas?|responses?)( (en|on|to|a) .*)?|comentarios?|comentaris|comments?|respuestas|responses)$/i.test(t.trim().replace(/\s+/g, ' '));
