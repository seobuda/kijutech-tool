import type { NextConfig } from 'next';
import { backgroundWorkers } from './lib/core/runtime-mode';

const { preview: isolatedPreview } = backgroundWorkers(process.env);

// Cabeceras de seguridad básicas para todas las rutas.
// - No se fija script-src: Next.js usa scripts en línea y una CSP con nonce exige un montaje
//   aparte (proxy.ts); aquí solo van las directivas que no rompen nada.
// - HSTS solo tiene efecto sobre HTTPS (en 127.0.0.1 por HTTP el navegador lo ignora).
// - form-action admite además https://accounts.google.com (1 dic 2026): «Conectar con Google» de Google Ads es un POST del
//   propio panel (mismo origen, Fable) que responde 303 al consentimiento de Google, y Chrome aplica form-action también a
//   esa redirección; sin esta entrada el botón no hacía nada (petición abortada). Solo ese origen, nada más.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), payment=(), usb=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self' https://accounts.google.com; object-src 'none'"
  }
];

// Next.js 16: `experimental.ppr` y `clientSegmentCache` ya no existen
// (PPR pasó a Cache Components, que no usamos). Se retiran sin sustituto.
const nextConfig: NextConfig = {
  // El laboratorio escucha dentro de Docker, pero Chrome accede por la interfaz local.
  ...((process.env.ADS_TRIAL_TENANT && process.env.BASE_URL === 'http://127.0.0.1:3217') || isolatedPreview
    ? { allowedDevOrigins: ['127.0.0.1'] } : {}),
  // La imagen comprueba los tipos de la aplicación, sin las pruebas: con ellas pasaba de los 3 GB del Dockerfile (30 dic 2026).
  // El proyecto entero, pruebas incluidas, lo comprueban scripts/test-commit.sh y scripts/deploy.sh antes de publicar.
  typescript: { tsconfigPath: 'tsconfig.build.json' },
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // El registro público y los precios ya no existen: cualquier enlace viejo va al inicio de sesión.
  async redirects() {
    return [
      { source: '/login', destination: '/sign-in', permanent: false },
      { source: '/register', destination: '/sign-in', permanent: false },
      { source: '/sign-up', destination: '/sign-in', permanent: false },
      { source: '/pricing', destination: '/sign-in', permanent: false },
      // Google Ads v2 (23 dic 2026): los enlaces ya repartidos (avisos, correos, marcadores) abren la pantalla nueva con sus filtros.
      { source: '/dashboard/ads/cartera', destination: '/dashboard/ads/cuentas', permanent: false },
      { source: '/dashboard/ads/leads', destination: '/dashboard/ads/medicion', permanent: false },
      { source: '/dashboard/ads/ajustes/cuentas', destination: '/dashboard/ads/alta', permanent: false },
      { source: '/dashboard/ads/cuentas/:accountId/terminos', destination: '/dashboard/ads/cuentas/:accountId/busquedas', permanent: false },
      { source: '/dashboard/ads/cuentas/:accountId/rendimiento', has: [{ type: 'query', key: 'nivel', value: 'terminos' }], destination: '/dashboard/ads/cuentas/:accountId/busquedas', permanent: false },
      { source: '/dashboard/ads/cuentas/:accountId/rendimiento', destination: '/dashboard/ads/cuentas/:accountId/campanas', permanent: false },
      { source: '/dashboard/ads/cuentas/:accountId/acuerdo', destination: '/dashboard/ads/cuentas/:accountId/objetivo', permanent: false }
    ];
  }
};

export default nextConfig;
