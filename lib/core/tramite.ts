// Páginas a las que se llega después de hacer algo: los pasos de una compra o un «gracias por escribir». PURO.
// No se enlazan desde la web, así que no están «aisladas», y da igual que Google no las guarde.
const TRAMITE =
  /\/(carrito|cart|cistella|basket|checkout|finalizar-compra|pago|pedido-(recibido|realizado|confirmado|completado|fallido)|order-(received|confirmation|confirmed|completed?|failed)|confirmacion(-de(l)?-(compra|pedido|reserva|pago))?|purchase-(confirmation|history)|transaction-(failed|completed?)|receipt|mi-cuenta|my-account|gracias(-por-[\w-]+)?|gracies(-per-[\w-]+)?|thank-you(-for-[\w-]+|-page)?)\/?$/i;
/** Las que se pueden ocultar a Google sin dudar. «/basket/» es baloncesto y «/gracias-por-estos-10-anos/», un artículo. */
const SEGURO =
  /\/(carrito|cistella|cart|checkout|finalizar-compra|pedido-(recibido|realizado|confirmado|completado|fallido)|order-(received|confirmation|confirmed|completed?|failed)|confirmacion-de(l)?-(compra|pedido|reserva|pago)|purchase-(confirmation|history)|transaction-(failed|completed?)|mi-cuenta|my-account|gracias(-por-(contact|escrib|compr|registr|suscri|inscri|envi|solicit|reserv|(tu|su)-(compra|mensaje|pedido|reserva|solicitud|consulta|registro|inscripcion|suscripcion))[\w-]*)?|gracies(-per-(contact|escriu|compr|registr|subscri|inscri|envi|reserv)[\w-]*)?|thank-you(-for-(contact|order|buy|purchas|subscri|regist|your-)[\w-]*|-page)?)\/?$/i;
const casa = (re: RegExp, url: string): boolean => {
  try {
    return re.test(new URL(url).pathname);
  } catch {
    return false;
  }
};
/** Por su nombre, una versión antigua o la página de un anuncio. Solo cuenta el final: la hija de una antigua puede ser la de ahora. El nombre no basta: «agencia-ads» es un servicio. */
const OTRA_EPOCA = /^\/lp-[\w-]+\/?$|\/(?!(?:[\w-]+-)?(?:google|meta|facebook|instagram|tiktok|linkedin|pinterest|twitter|x|amazon|youtube|bing|microsoft|search|shopping|display|agencia|gestion|campa[\w]*|de)-ads\/?$)(?![\w-]*years?-old\/?$)[\w-]+-(?:old(?:-\d)?|ads)\/?$/i;
export const esDeTramite = (url: string): boolean => casa(TRAMITE, url);
export const sePuedeOcultar = (url: string): boolean => casa(SEGURO, url);
export const esDeOtraEpoca = (url: string): boolean => casa(OTRA_EPOCA, url);
