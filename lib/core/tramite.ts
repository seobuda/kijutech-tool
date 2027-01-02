// Páginas a las que se llega después de hacer algo: los pasos de una compra o un «gracias por escribir». PURO.
// No se enlazan desde la web, así que no están «aisladas», y da igual que Google no las guarde.
const TRAMITE =
  /\/(carrito|cart|cistella|basket|checkout|finalizar-compra|pago|pedido-(recibido|realizado|confirmado|completado|fallido)|order-(received|confirmation|confirmed|completed?|failed)|confirmacion(-de(l)?-(compra|pedido|reserva|pago))?|purchase-(confirmation|history)|transaction-(failed|completed?)|receipt|mi-cuenta|my-account|gracias(-por-[\w-]+)?|gracies(-per-[\w-]+)?|thank-you(-for-[\w-]+|-page)?)\/?$/i;
export function esDeTramite(url: string): boolean {
  try {
    return TRAMITE.test(new URL(url).pathname);
  } catch {
    return false;
  }
}
