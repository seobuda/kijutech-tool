/**
 * Kijutech · Tope de gasto diario por cuenta (script de Google Ads en la MCC).
 *
 * Decisión 10b del paquete C (aprobada por Enric el 29 nov 2026; investigación §13.1 y PRO-11). Instalación y uso:
 * docs/ads/SCRIPT-TOPE-GASTO.md. Lo instala una persona en la MCC; la herramienta no lo instala ni lo cambia.
 *
 * Qué hace, cada vez que se ejecuta (programado cada hora):
 *   1. Para cada cuenta de la MCC que tenga un tope (en TOPES o en la hoja de cálculo), mira el gasto de HOY en la zona
 *      horaria de la cuenta.
 *   2. Si el gasto de hoy SUPERA el tope: pausa las campañas activas de esa cuenta (Búsqueda, Performance Max, Display,
 *      Shopping, vídeo y Demand Gen cuando el script puede verlas), les pone la etiqueta ETIQUETA y envía un correo.
 *   3. NUNCA reanuda nada. Para volver a encender, una persona quita la etiqueta y activa las campañas a mano (lo explica
 *      el correo). Una cuenta sin tope no se toca nunca.
 *
 * Seguridad:
 *   - MODO_PRUEBA = true (por defecto): NO pausa nada; solo envía el correo con lo que habría hecho. Pasar a false solo
 *     cuando Enric lo decida, después de una semana de correos de prueba coherentes.
 *   - Sin secretos: este archivo no lleva claves ni contraseñas. Solo correos de la agencia y, si se usa, la URL de una
 *     hoja de cálculo de la agencia (compartida solo con la agencia).
 *   - El gasto de hoy de Google puede llegar con hasta unas 3 horas de retraso: el tope corta tarde, nunca antes.
 *   - Las campañas que pausa salen en el historial de cambios de la cuenta como hechas por un script.
 */

// ---------------------------------------------------------------------------------------------------------------------
// AJUSTES (lo único que se edita)
// ---------------------------------------------------------------------------------------------------------------------

/** true = solo avisa de lo que haría (no pausa). false = pausa de verdad. */
var MODO_PRUEBA = true;

/** Correos de la agencia que reciben el aviso (separados por comas). Nunca correos de clientes. */
var CORREOS = 'enric@kijutech.com';

/**
 * Tope en euros (moneda de la cuenta) de gasto al día, por id de cuenta (con o sin guiones). Una cuenta que no está aquí
 * ni en la hoja NO tiene tope y no se toca. Ejemplo: '123-456-7890': 150.
 */
var TOPES = {
  // '123-456-7890': 150,
};

/**
 * Opcional: URL de una hoja de cálculo de la agencia con dos columnas en la primera pestaña: «cuenta» (id, con o sin
 * guiones) y «tope» (euros al día). Si se pone, manda sobre TOPES para las cuentas que aparezcan en ella. Vacío = no usar.
 */
var HOJA_TOPES_URL = '';

/** Etiqueta que se pone a las campañas pausadas por el tope (para encontrarlas y reanudarlas a mano). */
var ETIQUETA = 'Kijutech tope de gasto';

/** Tope mínimo aceptado (evita un tope de 0 o mal escrito que pausaría la cuenta en cuanto gaste un céntimo). */
var TOPE_MINIMO = 5;

// ---------------------------------------------------------------------------------------------------------------------
// NO TOCAR DE AQUÍ PARA ABAJO
// ---------------------------------------------------------------------------------------------------------------------

function main() {
  var topes = leerTopes();
  var ids = Object.keys(topes);
  if (!ids.length) {
    Logger.log('Ninguna cuenta tiene tope: no se hace nada.');
    return;
  }
  // executeInParallel admite como mucho 50 cuentas por ejecución: se procesan por tandas en ejecuciones sucesivas no hace
  // falta con 25 cuentas, pero si hay más de 50 se avisa por correo para partir el script.
  if (ids.length > 50) {
    MailApp.sendEmail(CORREOS, '[Kijutech] Tope de gasto: más de 50 cuentas con tope', 'El script solo puede revisar 50 cuentas por ejecución. Hay ' + ids.length + '. Revisa docs/ads/SCRIPT-TOPE-GASTO.md (apartado «Más de 50 cuentas»).');
    ids = ids.slice(0, 50);
  }
  AdsManagerApp.accounts()
    .withIds(ids.map(conGuiones))
    .executeInParallel('revisarCuenta', 'resumen', JSON.stringify({ topes: topes, prueba: MODO_PRUEBA, etiqueta: ETIQUETA }));
}

/** Se ejecuta dentro de cada cuenta (en paralelo). Devuelve un texto JSON con lo que pasó. */
function revisarCuenta(argumentos) {
  var args = JSON.parse(argumentos);
  var cuenta = AdsApp.currentAccount();
  var id = soloDigitos(cuenta.getCustomerId());
  var tope = args.topes[id];
  var salida = { id: conGuiones(id), nombre: cuenta.getName(), moneda: cuenta.getCurrencyCode(), tope: tope, gasto: null, accion: 'nada', campanas: [], errores: [] };
  if (!(tope >= TOPE_MINIMO)) {
    salida.accion = 'sin_tope_valido';
    return JSON.stringify(salida);
  }
  // El tope está en euros: una cuenta en otra moneda no se toca (se avisa para ponerle un tope en su moneda).
  if (cuenta.getCurrencyCode() !== 'EUR') {
    salida.accion = 'moneda_no_eur';
    return JSON.stringify(salida);
  }
  var gasto = cuenta.getStatsFor('TODAY').getCost();
  salida.gasto = gasto;
  if (gasto <= tope) return JSON.stringify(salida);

  // Ya pausada hoy por el tope: no se repite ni se vuelve a avisar (la etiqueta lo marca).
  var activas = campanasActivas();
  if (!activas.length) {
    salida.accion = 'ya_parada';
    return JSON.stringify(salida);
  }
  salida.accion = args.prueba ? 'pausaria' : 'pausada';
  if (!args.prueba) asegurarEtiqueta(args.etiqueta);
  for (var i = 0; i < activas.length; i++) {
    var c = activas[i];
    salida.campanas.push(c.getName());
    if (args.prueba) continue;
    try {
      c.pause();
      c.applyLabel(args.etiqueta);
    } catch (e) {
      salida.errores.push(c.getName() + ': ' + e);
    }
  }
  return JSON.stringify(salida);
}

/** Recoge los resultados de todas las cuentas y envía UN correo si alguna superó su tope. */
function resumen(resultados) {
  var lineas = [];
  var hubo = false;
  for (var i = 0; i < resultados.length; i++) {
    var r = resultados[i];
    if (r.getStatus() !== 'OK') {
      lineas.push('ERROR en ' + r.getCustomerId() + ': ' + r.getError());
      hubo = true;
      continue;
    }
    var s = JSON.parse(r.getReturnValue());
    if (s.accion === 'moneda_no_eur') {
      hubo = true;
      lineas.push('SIN REVISAR · ' + s.nombre + ' (' + s.id + '): la cuenta está en ' + s.moneda + ' y el tope en euros. Quita su tope o adáptalo.');
      continue;
    }
    if (s.accion === 'pausada' || s.accion === 'pausaria') {
      hubo = true;
      lineas.push(
        (s.accion === 'pausada' ? 'PAUSADA' : 'PRUEBA (no se ha pausado nada)') + ' · ' + s.nombre + ' (' + s.id + '): gasto de hoy ' + s.gasto.toFixed(2) + ' ' + s.moneda + ', tope ' + s.tope + ' ' + s.moneda + '.\n  Campañas: ' + s.campanas.join(', ') + (s.errores.length ? '\n  Errores: ' + s.errores.join('; ') : '')
      );
    }
  }
  if (!hubo) {
    Logger.log('Todas las cuentas por debajo de su tope.');
    // Latido semanal (lunes, primera ejecución de las 9): el script depende del usuario que lo autorizó; si deja de
    // llegar este correo, el freno no está funcionando.
    var ahora = new Date();
    var hora = Number(Utilities.formatDate(ahora, AdsApp.currentAccount().getTimeZone(), 'H'));
    var dia = Utilities.formatDate(ahora, AdsApp.currentAccount().getTimeZone(), 'u');
    if (dia === '1' && hora === 9) MailApp.sendEmail(CORREOS, '[Kijutech] Tope de gasto: sigo funcionando', 'El script del tope de gasto revisó ' + resultados.length + ' cuenta(s) con tope y ninguna lo superó. ' + (MODO_PRUEBA ? 'Sigue en MODO_PRUEBA.' : 'Está activo (pausa de verdad).') + ' Si un lunes no llega este correo, el script ha dejado de ejecutarse.');
    return;
  }
  var cuerpo =
    lineas.join('\n\n') +
    '\n\n' +
    (MODO_PRUEBA
      ? 'El script está en MODO_PRUEBA: no ha cambiado nada. Si esto debería haber pausado, revisa el tope de la cuenta.'
      : 'Las campañas quedan PAUSADAS y con la etiqueta «' + ETIQUETA + '». El script NO las reanuda nunca. Para reanudar: en la cuenta, filtra por la etiqueta, activa las campañas y quita la etiqueta. Si el gasto era legítimo, sube el tope antes (o mañana volverá a cortar).') +
    '\n\nScript: Kijutech tope de gasto (docs/ads/SCRIPT-TOPE-GASTO.md).';
  MailApp.sendEmail(CORREOS, (MODO_PRUEBA ? '[Kijutech · PRUEBA] ' : '[Kijutech] ') + 'Tope de gasto superado', cuerpo);
}

// --- Utilidades --------------------------------------------------------------------------------------------------------

function leerTopes() {
  var topes = {};
  for (var k in TOPES) {
    if (Object.prototype.hasOwnProperty.call(TOPES, k)) {
      var v = Number(TOPES[k]);
      if (soloDigitos(k).length === 10 && v >= TOPE_MINIMO) topes[soloDigitos(k)] = v;
    }
  }
  if (HOJA_TOPES_URL) {
    var filas = SpreadsheetApp.openByUrl(HOJA_TOPES_URL).getSheets()[0].getDataRange().getValues();
    for (var i = 1; i < filas.length; i++) {
      var id = soloDigitos(String(filas[i][0]));
      var tope = Number(String(filas[i][1]).replace(',', '.'));
      if (id.length === 10 && tope >= TOPE_MINIMO) topes[id] = tope;
    }
  }
  return topes;
}

/** Campañas activas (no pausadas ni eliminadas) de todos los tipos que el script puede ver. */
function campanasActivas() {
  var out = [];
  var colecciones = [AdsApp.campaigns(), AdsApp.performanceMaxCampaigns(), AdsApp.shoppingCampaigns(), AdsApp.videoCampaigns()];
  if (typeof AdsApp.demandGenCampaigns === 'function') colecciones.push(AdsApp.demandGenCampaigns());
  for (var i = 0; i < colecciones.length; i++) {
    try {
      var it = colecciones[i].withCondition("campaign.status = 'ENABLED'").get();
      while (it.hasNext()) out.push(it.next());
    } catch (e) {
      Logger.log('No se pudo leer un tipo de campaña: ' + e);
    }
  }
  return out;
}

function asegurarEtiqueta(nombre) {
  if (!AdsApp.labels().withCondition("label.name = '" + nombre.replace(/'/g, "\\'") + "'").get().hasNext()) AdsApp.createLabel(nombre, 'Pausada por el tope de gasto diario de Kijutech (no se reanuda sola)');
}

function soloDigitos(s) {
  return String(s).replace(/\D/g, '');
}

function conGuiones(id) {
  var d = soloDigitos(id);
  return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
}
