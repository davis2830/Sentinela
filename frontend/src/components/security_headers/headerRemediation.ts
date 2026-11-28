export interface HeaderRemediationGuide {
  shortCode: string;
  recommendedHeaderName: string;
  recommendedValue: string;
  tip: string;
  snippets: {
    nginx: string;
    apache: string;
    cloudflare: string;
  };
}

export const HEADER_REMEDIATION: Record<string, HeaderRemediationGuide> = {
  "content-security-policy": {
    shortCode: "CSP",
    recommendedHeaderName: "Content-Security-Policy-Report-Only",
    recommendedValue:
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; frame-ancestors 'none'; base-uri 'self'",
    tip: "Empieza con Content-Security-Policy-Report-Only para detectar recursos bloqueados sin romper el sitio en producción; luego pasa a Content-Security-Policy.",
    snippets: {
      nginx:
        'add_header Content-Security-Policy-Report-Only "default-src \'self\'; frame-ancestors \'none\'; base-uri \'self\'" always;',
      apache:
        'Header always set Content-Security-Policy-Report-Only "default-src \'self\'; frame-ancestors \'none\'; base-uri \'self\'"',
      cloudflare:
        "Rules → Transform Rules → Modify Response Header → Set static:\nHeader: Content-Security-Policy-Report-Only\nValue: default-src 'self'; frame-ancestors 'none'; base-uri 'self'",
    },
  },
  "strict-transport-security": {
    shortCode: "HSTS",
    recommendedHeaderName: "Strict-Transport-Security",
    recommendedValue: "max-age=31536000; includeSubDomains",
    tip: "Asegúrate primero de tener redirección 301 de HTTP a HTTPS en todo el dominio. Inicia con max-age=300 en pruebas antes de subir a 1 año (31536000).",
    snippets: {
      nginx:
        'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;',
      apache:
        'Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"',
      cloudflare:
        "SSL/TLS → Edge Certificates → HTTP Strict Transport Security (HSTS) → Enable HSTS (Max Age: 12 months, Include subdomains).",
    },
  },
  "x-frame-options": {
    shortCode: "XFO",
    recommendedHeaderName: "X-Frame-Options",
    recommendedValue: "DENY",
    tip: "Cabecera de respaldo para navegadores antiguos. Si ya defines frame-ancestors en tu CSP, Sentinel acredita estos puntos automáticamente.",
    snippets: {
      nginx: 'add_header X-Frame-Options "DENY" always;',
      apache: 'Header always set X-Frame-Options "DENY"',
      cloudflare:
        "Rules → Transform Rules → Modify Response Header → Set static:\nHeader: X-Frame-Options\nValue: DENY",
    },
  },
  "x-content-type-options": {
    shortCode: "XCTO",
    recommendedHeaderName: "X-Content-Type-Options",
    recommendedValue: "nosniff",
    tip: "Seguro de habilitar de inmediato en prácticamente cualquier sitio o API sin riesgo de romper funcionalidad.",
    snippets: {
      nginx: 'add_header X-Content-Type-Options "nosniff" always;',
      apache: 'Header always set X-Content-Type-Options "nosniff"',
      cloudflare:
        "SSL/TLS → Edge Certificates → HSTS → No-Sniff Header (o Transform Rules: X-Content-Type-Options = nosniff).",
    },
  },
  "referrer-policy": {
    shortCode: "Referrer",
    recommendedHeaderName: "Referrer-Policy",
    recommendedValue: "strict-origin-when-cross-origin",
    tip: "Mantiene la URL completa en tu propio dominio y solo comparte el origen al salir hacia terceros HTTPS.",
    snippets: {
      nginx:
        'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
      apache:
        'Header always set Referrer-Policy "strict-origin-when-cross-origin"',
      cloudflare:
        "Rules → Transform Rules → Modify Response Header → Set static:\nHeader: Referrer-Policy\nValue: strict-origin-when-cross-origin",
    },
  },
  "permissions-policy": {
    shortCode: "Permissions",
    recommendedHeaderName: "Permissions-Policy",
    recommendedValue: "camera=(), microphone=(), geolocation=()",
    tip: "Deshabilita APIs del navegador que tu sitio no utiliza para reducir superficie ante scripts de terceros.",
    snippets: {
      nginx:
        'add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;',
      apache:
        'Header always set Permissions-Policy "camera=(), microphone=(), geolocation=()"',
      cloudflare:
        "Rules → Transform Rules → Modify Response Header → Set static:\nHeader: Permissions-Policy\nValue: camera=(), microphone=(), geolocation=()",
    },
  },
  "cross-origin-opener-policy": {
    shortCode: "COOP",
    recommendedHeaderName: "Cross-Origin-Opener-Policy",
    recommendedValue: "same-origin",
    tip: "Opcional (no penaliza la nota). Útil para aislar sesiones sensibles; verifica que no afecte popups de OAuth o pasarelas de pago.",
    snippets: {
      nginx: 'add_header Cross-Origin-Opener-Policy "same-origin" always;',
      apache: 'Header always set Cross-Origin-Opener-Policy "same-origin"',
      cloudflare:
        "Rules → Transform Rules → Modify Response Header → Set static:\nHeader: Cross-Origin-Opener-Policy\nValue: same-origin",
    },
  },
  "cross-origin-resource-policy": {
    shortCode: "CORP",
    recommendedHeaderName: "Cross-Origin-Resource-Policy",
    recommendedValue: "same-site",
    tip: "Opcional (no penaliza la nota). Impide que otros dominios incrusten tus recursos; usa same-site o cross-origin si sirves assets públicos.",
    snippets: {
      nginx: 'add_header Cross-Origin-Resource-Policy "same-site" always;',
      apache: 'Header always set Cross-Origin-Resource-Policy "same-site"',
      cloudflare:
        "Rules → Transform Rules → Modify Response Header → Set static:\nHeader: Cross-Origin-Resource-Policy\nValue: same-site",
    },
  },
  "x-xss-protection": {
    shortCode: "X-XSS",
    recommendedHeaderName: "X-XSS-Protection",
    recommendedValue: "0",
    tip: "Cabecera obsoleta retirada de los navegadores modernos. Elimínala o fíjala en 0 y confía en Content-Security-Policy.",
    snippets: {
      nginx: 'add_header X-XSS-Protection "0" always;',
      apache: 'Header always unset X-XSS-Protection',
      cloudflare:
        "Rules → Transform Rules → Modify Response Header → Remove:\nHeader: X-XSS-Protection",
    },
  },
};
