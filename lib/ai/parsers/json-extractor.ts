// Los modelos a veces envuelven el JSON en markdown o añaden texto antes
// o después pese a que el prompt lo prohíba explícitamente. Se intentan
// varias estrategias de extracción en orden, de la más estricta a la más
// permisiva, y se usa la primera que produzca JSON parseable.
//
// Lanza un Error genérico si ninguna estrategia funciona — cada parser
// que use esta función (ej. competitor-analysis.ts) se encarga de
// capturarlo y envolverlo en su propio tipo de error con la respuesta
// cruda adjunta, para poder mostrarla en un panel de diagnóstico cuando
// el parseo falla.
export function extractJsonFromLLMResponse(text: string): unknown {
  const trimmed = text.trim();

  // 1. La respuesta ya es JSON válido tal cual.
  try {
    return JSON.parse(trimmed);
  } catch {
    // sigue con la siguiente estrategia
  }

  // 2. Extrae desde la primera "{" hasta la última "}" del string,
  // por si el modelo añadió texto antes/después del objeto JSON.
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
    } catch {
      // sigue con la siguiente estrategia
    }
  }

  // 3. Extrae el contenido de un bloque ```json ... ``` o ``` ... ```.
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1]);
    } catch {
      // sigue con la siguiente estrategia
    }
  }

  // 4. Reparación prudente (14 dic 2026: el estratega falló por un JSON casi bueno): sobre el trozo entre llaves (o el
  // bloque ```), quitar comas finales y escapar saltos de línea y tabuladores reales dentro de las cadenas. No inventa
  // contenido: si aun así no parsea, falla igual.
  const candidates = [firstBrace !== -1 && lastBrace > firstBrace ? trimmed.slice(firstBrace, lastBrace + 1) : null, fenceMatch ? fenceMatch[1] : null];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return JSON.parse(repairJson(candidate));
    } catch {
      // sigue
    }
  }

  // 5. Ninguna estrategia funcionó.
  throw new Error('La respuesta de la IA no es JSON válido');
}

/** Repara lo típico de un JSON escrito por un modelo: comas finales y saltos de línea crudos dentro de cadenas. */
export function repairJson(src: string): string {
  let out = '';
  let inStr = false;
  let esc = false;
  for (const ch of src) {
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      else if (ch === '\n') {
        out += '\\n';
        continue;
      } else if (ch === '\r') continue;
      else if (ch === '\t') {
        out += '\\t';
        continue;
      }
      out += ch;
      continue;
    }
    if (ch === '"') inStr = true;
    // Coma final antes de cerrar (solo fuera de las cadenas): se quita la coma y se conservan los espacios.
    if (ch === '}' || ch === ']') {
      const m = out.match(/,(\s*)$/);
      if (m) out = out.slice(0, out.length - m[0].length) + m[1];
    }
    out += ch;
  }
  return out;
}
