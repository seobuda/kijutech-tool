// SEO · páginas a las que se llega después de hacer algo: los pasos de una compra o un «gracias por escribir». PURO.
// No se enlazan desde la web, así que no están «aisladas», y da igual que Google no las guarde.
const TRAMITE = /\/(carrito|cart|cistella|basket|checkout|finalizar-compra|pago|pedido-[\w-]+|order-[\w-]+|(confirmacion|recibo)(-[\w-]+)?|purchase-[\w-]+|transaction-[\w-]+|receipt|mi-cuenta|my-account|gracias[\w-]*|thank-you[\w-]*)\/?$/i;
export function esDeTramite(url: string): boolean {
  try {
    return TRAMITE.test(new URL(url).pathname);
  } catch {
    return false;
  }
}
