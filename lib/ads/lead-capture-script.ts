// Módulo Google Ads · script de captura del identificador de clic (paso 0b, MED-05; docs/ads/DISENO-TECNICO-ADS.md
// «Paso leads», L.3, corregido con la auditoría Opus). Es TEXTO que la guía deja copiar para pegarlo en la web del cliente,
// en su contenedor de etiquetas o en el código de seguimiento del embudo de GoHighLevel. No se sirve desde nuestro
// servidor: ningún visitante de la web del cliente llega a nuestra herramienta.
//
// Qué hace en el navegador del visitante:
//  1. Lee de la URL gclid, gbraid, wbraid, msclkid, fbclid, utm_* y kj_cid (formato y longitud validados) y la hora del clic.
//  2. Consentimiento: empieza en «unknown». Solo cuenta las ACTUALIZACIONES del modo de consentimiento de Google
//     (gtag('consent', 'update', …), sin `region`: un «default» no es una decisión del visitante) o la llamada del banner
//     KijuClick.consent(adUserData, adPersonalization). Solo guarda en localStorage (90 días) con ad_storage y
//     ad_user_data concedidos; si el visitante lo retira, borra lo guardado. Sin consentimiento usa los parámetros solo en la
//     página actual.
//  3. Rellena campos ocultos (gclid, gbraid, wbraid, utm_*, kj_cid, kj_ct, kj_consent, kj_cp) SOLO en los formularios
//     elegidos (KJ_CLICK.forms, un selector CSS; por defecto los marcados con data-kj-click) y añade los parámetros solo a
//     los iframes de formularios de GoHighLevel. Así el identificador no se filtra a boletines, buscadores o chats.
//     Recalcula el consentimiento al enviar el formulario.
//  4. No envía nada a ningún sitio, no usa cookies, no lee lo que escribe el visitante. Valores siempre con `.value`.
// Sin «${» ni comillas invertidas dentro: el texto va tal cual.

export const LEAD_CAPTURE_VERSION = '1.1';

export const LEAD_CAPTURE_SCRIPT = String.raw`<script data-kj-click="1.1">
/* Kijutech · captura del identificador de clic v1.1 (KijuClick). Sin cookies; no envía datos a ningún sitio. */
(function (w, d) {
  if (w.KijuClick) return;
  var CFG = w.KJ_CLICK || {};
  var FORMS = typeof CFG.forms === 'string' && CFG.forms ? CFG.forms : 'form[data-kj-click]';
  var KEY = 'kj_click';
  var TTL = 90 * 86400000;
  var IDS = ['gclid', 'gbraid', 'wbraid', 'msclkid', 'fbclid'];
  var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'kj_cid'];
  var ID_RE = /^[A-Za-z0-9_\-.~]{6,300}$/;
  var UTM_RE = /^[^<>"']{1,120}$/;
  var BQ = String.fromCharCode(96);
  var IFRAME_RE = /^https:\/\/([a-z0-9-]+\.)*(leadconnectorhq\.com|msgsndr\.com)\//i;
  var adStorage = 'unknown', adUserData = 'unknown', adPers = 'unknown';

  function readUrl() {
    var out = {}, q;
    try { q = new URLSearchParams(w.location.search); } catch (e) { return out; }
    IDS.forEach(function (k) { var v = q.get(k); if (v && ID_RE.test(v)) out[k] = v; });
    UTM.forEach(function (k) { var v = q.get(k); if (v && UTM_RE.test(v) && v.indexOf(BQ) === -1) out[k] = v; });
    return out;
  }
  function load() {
    try {
      var raw = w.localStorage.getItem(KEY);
      if (!raw) return {};
      var o = JSON.parse(raw);
      if (!o || typeof o !== 'object' || !o.t || Date.now() - o.t > TTL) { w.localStorage.removeItem(KEY); return {}; }
      var v = o.v || {};
      v.kj_ct = String(o.t);
      return v;
    } catch (e) { return {}; }
  }
  function forget() { try { w.localStorage.removeItem(KEY); } catch (e) {} }
  var fromUrl = readUrl();
  var hasNewClick = IDS.some(function (k) { return fromUrl[k]; });
  var clickTime = Date.now();
  if (hasNewClick) fromUrl.kj_ct = String(clickTime);
  function canStore() { return adStorage === 'granted' && adUserData === 'granted'; }
  function consentValue() { return adUserData === 'denied' || adStorage === 'denied' ? 'denied' : adUserData === 'granted' ? 'granted' : 'unknown'; }
  function current() {
    if (hasNewClick || !canStore()) return fromUrl;
    var s = load(), m = {};
    Object.keys(s).forEach(function (k) { m[k] = s[k]; });
    Object.keys(fromUrl).forEach(function (k) { m[k] = fromUrl[k]; });
    return m;
  }
  function persist() {
    if (consentValue() === 'denied') { forget(); return; }
    if (canStore() && hasNewClick) {
      var v = {};
      IDS.concat(UTM).forEach(function (k) { if (fromUrl[k]) v[k] = fromUrl[k]; });
      try { w.localStorage.setItem(KEY, JSON.stringify({ t: clickTime, v: v })); } catch (e) {}
    }
  }
  function setField(form, name, value) {
    var el = form.querySelector('input[name="' + name + '"]');
    if (!el) {
      if (!value) return;
      el = d.createElement('input');
      el.type = 'hidden';
      el.name = name;
      form.appendChild(el);
    }
    el.value = value || '';
  }
  function fillForm(form) {
    var v = current();
    IDS.concat(UTM).concat(['kj_ct']).forEach(function (k) { setField(form, k, v[k] || ''); });
    setField(form, 'kj_consent', consentValue());
    setField(form, 'kj_cp', adPers);
    if (!form.getAttribute('data-kj-bound')) {
      form.setAttribute('data-kj-bound', '1');
      form.addEventListener('submit', function () { fillForm(form); }, true);
    }
  }
  function fillIframe(f) {
    var orig = f.getAttribute('data-kj-src') || f.src;
    if (!orig || !IFRAME_RE.test(orig)) return;
    f.setAttribute('data-kj-src', orig);
    var v = current();
    var q = new URLSearchParams();
    Object.keys(v).forEach(function (k) { if (orig.indexOf(k + '=') === -1) q.set(k, v[k]); });
    q.set('kj_consent', consentValue());
    q.set('kj_cp', adPers);
    /* Se reconstruye cuando cambia el consentimiento (el banner suele decidir después de cargar). */
    var next = orig + (orig.indexOf('?') === -1 ? '?' : '&') + q.toString();
    if (f.src !== next) f.src = next;
  }
  function fillAll() {
    var forms = [];
    try { forms = d.querySelectorAll(FORMS); } catch (e) { forms = []; }
    for (var i = 0; i < forms.length; i++) fillForm(forms[i]);
    var frames = d.getElementsByTagName('iframe');
    for (var j = 0; j < frames.length; j++) fillIframe(frames[j]);
  }
  function fromConsentArgs(a) {
    if (!a || a[0] !== 'consent' || a[1] !== 'update' || !a[2] || typeof a[2] !== 'object' || a[2].region) return;
    var s = a[2];
    if (s.ad_storage === 'granted' || s.ad_storage === 'denied') adStorage = s.ad_storage;
    if (s.ad_user_data === 'granted' || s.ad_user_data === 'denied') adUserData = s.ad_user_data;
    if (s.ad_personalization === 'granted' || s.ad_personalization === 'denied') adPers = s.ad_personalization;
  }
  function changed() { persist(); fillAll(); }
  function watchDataLayer() {
    var dl = w.dataLayer = w.dataLayer || [];
    for (var i = 0; i < dl.length; i++) fromConsentArgs(dl[i]);
    var push = dl.push;
    dl.push = function () {
      var r = push.apply(dl, arguments);
      for (var k = 0; k < arguments.length; k++) fromConsentArgs(arguments[k]);
      changed();
      return r;
    };
  }
  w.KijuClick = {
    version: '1.1',
    /* Desde el banner: KijuClick.consent(true, false) = datos de usuario sí, personalización no. */
    consent: function (userData, personalization) {
      adStorage = adUserData = userData ? 'granted' : 'denied';
      adPers = personalization ? 'granted' : 'denied';
      changed();
    },
    fill: fillAll
  };
  watchDataLayer();
  persist();
  function start() {
    fillAll();
    var pending = 0;
    if (w.MutationObserver) new MutationObserver(function () { if (pending) return; pending = setTimeout(function () { pending = 0; fillAll(); }, 300); }).observe(d.documentElement, { childList: true, subtree: true });
  }
  if (d.readyState === 'loading') d.addEventListener('DOMContentLoaded', start); else start();
})(window, document);
</script>`;

/** Marcadores con los que la comprobación MED-15 reconoce el script en el HTML de una landing. */
export const LEAD_CAPTURE_MARKERS = ['data-kj-click', 'KijuClick'];

/** Sufijo de URL final recomendado: solo kj_cid (no se toca utm_campaign para no romper los informes de GA4). */
export const FINAL_URL_SUFFIX = 'kj_cid={campaignid}';
