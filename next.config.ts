import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
];

const nextConfig: NextConfig = {
  // A base por estado é lida do disco pelas rotas de busca; o rastreamento não a enxerga sozinho.
  outputFileTracingIncludes: {
    "/api/churches": ["./data/churches/**/*.json", "./data/notices.json"],
    "/api/places": ["./data/churches/index.json"],
  },
  poweredByHeader: false,
  experimental: { agentUpgrade: "security" },
  // Endereço antigo: links já compartilhados e apps instalados seguem para o domínio atual, na mesma página.
  redirects: async () => [
    { source: "/:path*", has: [{ type: "host", value: "casas-de-oracao.vercel.app" }], destination: "https://casasdeoracao.com.br/:path*", permanent: true },
  ],
  headers: async () => [
    { source: "/(.*)", headers: securityHeaders },
    // O navegador precisa revalidar o service worker a cada visita para pegar atualizações.
    { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
  ],
};

export default nextConfig;
